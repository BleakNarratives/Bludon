import type { AgentSession } from '@earendil-works/pi-coding-agent';
import type { UdonEvent } from '@udon/events';

import { goTo, isInJob, markPlace } from './conversation.ts';
import type { Crew } from './crew.ts';
import { allowVerdict } from './findings.ts';
import type { KeptFlow, KeptJob } from './flow-book.ts';
import { writeAskVerdict, writeFlowSummary, writeGoOn, writeJobHead } from './flow-text.ts';
import type { JobReport } from './flow-text.ts';
import type { Route } from './route.ts';
import type { TurnResult } from './run-turn.ts';
import { readText } from './translate.ts';

export interface FlowAgentOptions {
  readonly crew: Crew;
  readonly onEvent: (event: UdonEvent) => void;
  readonly pi: AgentSession;
  readonly route: Route;
  /** Gives the agent a message. `said` is the part that the developer wrote. */
  readonly turn: (said: string | undefined, head: string) => Promise<TurnResult>;
}

/** The agent that works now. Each job has a new one, with a conversation of its own. */
export class FlowAgent {
  readonly #options: FlowAgentOptions;

  public constructor(options: FlowAgentOptions) {
    this.#options = options;
    allowVerdict(options.pi, false);
  }

  /** The last words of the agent. */
  public get answer(): string {
    const answer = this.#options.pi.messages.findLast(({ role }) => role === 'assistant');
    return answer === undefined ? '' : readText(answer);
  }

  /** Remembers where the chat is, before the first job. */
  public markChat(): string | null {
    return markPlace(this.#options.pi);
  }

  public knows(job: KeptJob, { request }: KeptFlow): boolean {
    return isInJob(this.#options.pi, job.name, request);
  }

  public async start(job: KeptJob, flow: KeptFlow, notice = ''): Promise<TurnResult> {
    const { onEvent, pi, turn } = this.#options;
    const { jobs, request } = flow;
    const { name, needs, round, sendsBack, task } = job;
    await goTo(pi, null);
    this.focus(job);
    const at = jobs.findIndex((one) => one.name === name) + 1;
    const count = jobs.length;
    onEvent({ at, count, job: name, round, type: 'job_started' });
    const head = writeJobHead({
      at,
      count,
      findings: jobs.filter((one) => one.sendsBack === name && one.problems.length > 0),
      job: name,
      names: jobs.map((one) => one.name),
      reports: readReports(jobs.filter((one) => needs.includes(one.name) || one === job)),
      request,
      round,
      sendsBack,
      task,
    });
    return turn(request, writeNotice(notice) + head);
  }

  /** The agent did not end its job, and does the rest now. */
  public async goOn(job: KeptJob, notice = '', said?: string): Promise<TurnResult> {
    this.focus(job);
    return this.#options.turn(said, `${writeNotice(notice)}${writeGoOn()}\n\n`);
  }

  /** An agent that checks forgot to say what it found. */
  public async askVerdict(): Promise<TurnResult> {
    return this.#options.turn(undefined, writeAskVerdict());
  }

  /** The model, the tools and the watchers of this job. */
  public focus({ model, name, sendsBack }: KeptJob): void {
    allowVerdict(this.#options.pi, sendsBack !== null);
    this.#options.route.take(model);
    this.#options.crew.focus(name);
  }

  /** The chat goes on where it was before the flow, and its agent hears what the others did. */
  public async returnToChat({ chatPlace, jobs, request }: KeptFlow): Promise<void> {
    const { crew, pi, route } = this.#options;
    await goTo(pi, chatPlace);
    // This also makes the chat the open part of the conversation after a restart.
    await pi.sendCustomMessage(
      {
        content: writeFlowSummary(request, readReports(jobs)),
        customType: 'udon-flow',
        display: false,
      },
      { triggerTurn: false },
    );
    allowVerdict(pi, false);
    route.take(null);
    crew.focus();
  }
}

function writeNotice(notice: string): string {
  return notice === '' ? '' : `${notice}\n\n`;
}

function readReports(jobs: readonly KeptJob[]): readonly JobReport[] {
  return jobs.filter(({ said }) => said.length > 0);
}
