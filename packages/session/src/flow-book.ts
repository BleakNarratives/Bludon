import type { WorkJob } from '@udon/config';
import type { Flow, FlowJob, UdonEvent } from '@udon/events';
import type { JobRecord } from '@udon/workspace';
import { z } from 'zod';

const MAX_SAID_CHARS = 12_000;

const said = z.strictObject({ by: z.enum(['agent', 'developer']), text: z.string() });
const keptJob = z.strictObject({
  model: z.string().nullable(),
  name: z.string(),
  needs: z.array(z.string()),
  needsApproval: z.boolean(),
  /** What it found wrong the last time. */
  problems: z.array(z.string()).default([]),
  /** How often it has started. */
  round: z.number().default(1),
  /** What the agent said at the end of each turn, and what the developer told it. */
  said: z.array(said),
  sendsBack: z.string().nullable().default(null),
  state: z.enum(['done', 'next', 'now', 'stopped', 'waits']),
  task: z.string(),
});
const kept = z.strictObject({
  /** Where the chat was before the flow. Null when it was empty. */
  chatPlace: z.string().nullable(),
  /** The chat goes on, and its agent knows what the flow did. */
  isBack: z.boolean(),
  isEnded: z.boolean(),
  jobs: z.array(keptJob),
  request: z.string(),
});

export type KeptJob = Readonly<z.infer<typeof keptJob>>;
export type KeptFlow = Readonly<z.infer<typeof kept>>;

export interface FlowBookOptions {
  readonly id: string;
  readonly onEvent: (event: UdonEvent) => void;
  readonly record: Pick<JobRecord, 'findFlow' | 'saveFlow'>;
}

/** What is known of the flow of a session. Each change goes to the disk and to the screen. */
export class FlowBook {
  readonly #options: FlowBookOptions;
  #flow: KeptFlow | undefined;

  public constructor(options: FlowBookOptions) {
    this.#options = options;
    this.#flow = readKept(options.record.findFlow(options.id));
    const { next } = this;
    if (next !== undefined && next.state !== 'waits') {
      // The last process ended in the middle of the job, or just before it.
      this.#flow = this.#replace(next, { ...next, state: 'stopped' });
    }
  }

  public get flow(): KeptFlow | undefined {
    return this.#flow;
  }

  /** The job that is not done yet. */
  public get next(): KeptJob | undefined {
    return this.#flow?.isEnded === false
      ? this.#flow.jobs.find(({ state }) => state !== 'done')
      : undefined;
  }

  public get history(): readonly UdonEvent[] {
    return this.#flow === undefined ? [] : [{ flow: describe(this.#flow), type: 'flow' }];
  }

  public start(jobs: readonly WorkJob[], request: string, chatPlace: string | null): void {
    this.#change({
      chatPlace,
      isBack: false,
      isEnded: false,
      jobs: jobs.map(({ model = null, name, needs, needsApproval, sendsBack = null, task }) => ({
        model,
        name,
        needs: [...needs],
        needsApproval,
        problems: [],
        round: 1,
        said: [],
        sendsBack,
        state: 'next',
        task,
      })),
      request,
    });
  }

  public setState(name: string, state: FlowJob['state']): void {
    this.#changeJob(name, (one) => ({ ...one, state }));
  }

  public setProblems(name: string, problems: readonly string[]): void {
    this.#changeJob(name, (one) => ({ ...one, problems: [...problems] }));
  }

  /** The jobs from `target` to the one that found problems do their work again. */
  public sendBack({ name, sendsBack }: KeptJob): void {
    const flow = this.#flow;
    const isAgain = (one: KeptJob): boolean =>
      one.name === sendsBack || one.name === name || one.needs.includes(sendsBack ?? '');
    if (flow !== undefined) {
      const jobs = flow.jobs.map((one) =>
        one.state !== 'next' && isAgain(one)
          ? { ...one, round: one.round + 1, state: 'next' as const }
          : one,
      );
      this.#change({ ...flow, jobs });
    }
  }

  public say(name: string, by: 'agent' | 'developer', text: string): void {
    const part = { by, text: text.trim().slice(0, MAX_SAID_CHARS) };
    if (part.text !== '') {
      this.#changeJob(name, (one) => ({ ...one, said: [...one.said, part] }));
    }
  }

  public end(): void {
    if (this.#flow !== undefined) {
      this.#change({ ...this.#flow, isEnded: true });
    }
  }

  public goBack(): void {
    if (this.#flow !== undefined) {
      this.#change({ ...this.#flow, isBack: true, isEnded: true });
    }
  }

  #changeJob(name: string, change: (one: KeptJob) => KeptJob): void {
    const job = this.#flow?.jobs.find((one) => one.name === name);
    const flow = job && this.#replace(job, change(job));
    if (flow !== undefined) {
      const isEnded = flow.isEnded || flow.jobs.every(({ state }) => state === 'done');
      this.#change({ ...flow, isEnded });
    }
  }

  #replace(old: KeptJob, job: KeptJob): KeptFlow | undefined {
    return (
      this.#flow && { ...this.#flow, jobs: this.#flow.jobs.map((one) => (one === old ? job : one)) }
    );
  }

  #change(flow: KeptFlow): void {
    const { id, onEvent, record } = this.#options;
    this.#flow = flow;
    record.saveFlow(id, JSON.stringify(flow));
    onEvent({ flow: describe(flow), type: 'flow' });
  }
}

/** Only for the screen. The next agents get the author of each part apart from its text. */
function writeReport({ said: parts }: KeptJob): string {
  return parts.map(({ by, text }) => (by === 'agent' ? text : `developer: ${text}`)).join('\n\n');
}

function describe({ isEnded, jobs, request }: KeptFlow): Flow {
  return {
    isEnded,
    jobs: jobs.map((one) => ({
      name: one.name,
      problems: one.problems,
      report: writeReport(one),
      state: one.state,
    })),
    request,
  };
}

function readKept(text: string | null): KeptFlow | undefined {
  try {
    return kept.safeParse(JSON.parse(text ?? 'null')).data;
  } catch {
    return undefined;
  }
}
