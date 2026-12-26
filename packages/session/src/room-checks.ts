import type { Api, Model } from '@earendil-works/pi-ai';
import type { AgentSession } from '@earendil-works/pi-coding-agent';
import type { RoomCheckRule, RoomRules } from '@udon/config';
import type { RoomCheck, RoomFinding } from '@udon/events';

import type { AgentStream } from './agent-stream.ts';
import { readCheck } from './room-sections.ts';
import { StreamWatcher } from './stream-watcher.ts';

/** Each check reads each of its parts, so more of them cost much. */
const MAX_OWN = 4;
const NO_ANSWER = 'its model gave no answer, so it did not read all';
const NO_PART = 'no part has the name that it should read';

export interface RoomChecksOptions {
  readonly findModel: (models: readonly string[]) => Promise<Model<Api> | undefined>;
  /** Something is new for the lead or for the screen. */
  readonly onChange: () => void;
  readonly pi: AgentSession;
  readonly rules: RoomRules;
}

interface Written {
  readonly part: string;
  readonly plan: string;
  readonly stream: AgentStream;
}

interface OpenCheck extends RoomCheckRule {
  readonly model: Promise<Model<Api> | undefined>;
  parts: readonly string[];
  problem: string;
  /** The parts that its model did not read to the end. */
  readonly unread: Set<string>;
}

/**
 * The agents that read the parts while they are written. Each one has one small responsibility.
 * They are cheap and often wrong, so only the lead hears what they find.
 */
export class RoomChecks {
  readonly #options: RoomChecksOptions;
  readonly #checks = new Map<string, OpenCheck>();
  readonly #written: Written[] = [];
  /** By the check and the part. */
  readonly #watchers = new Map<string, Promise<StreamWatcher | undefined>>();
  #findings: readonly RoomFinding[] = [];
  /** What the lead reads in its turn now. */
  #shown: readonly number[] = [];
  #isClosed = false;

  public constructor(options: RoomChecksOptions) {
    this.#options = options;
    for (const rule of options.rules.checks) {
      this.#add(rule, []);
    }
  }

  public get checks(): readonly RoomCheck[] {
    return [...this.#checks.values()].map(({ lookFor, name, parts, problem, unread }) => ({
      lookFor,
      name,
      parts: [...parts],
      problem: problem === '' && unread.size > 0 ? NO_ANSWER : problem,
    }));
  }

  public get findings(): readonly RoomFinding[] {
    return this.#findings;
  }

  public get hasNews(): boolean {
    return this.#findings.some(({ state }) => state === 'new');
  }

  /**
   * The lead describes a check, or says which parts a check of the project reads. Gives true when
   * it starts to read something that is written already.
   */
  public take(name: string, text: string): boolean {
    const before = this.#watchers.size;
    const { lookFor, parts } = readCheck(text);
    const { checks, mayAdd } = this.#options.rules;
    const known = this.#checks.get(name);
    if (known !== undefined) {
      known.parts = parts;
      this.#connect();
    } else if (mayAdd && lookFor !== '' && this.#checks.size - checks.length < MAX_OWN) {
      this.#add({ lookFor, models: [], name }, parts);
    }
    this.#options.onChange();
    return this.#watchers.size > before;
  }

  /** The writer of a part starts. */
  public follow(written: Written): void {
    this.#written.push(written);
    this.#connect();
  }

  /** All parts are written. Gives the checks that did not read all, so nobody takes them for a yes. */
  public listUnread(): readonly RoomCheck[] {
    for (const check of this.#checks.values()) {
      if (!this.#written.some(({ part }) => isFor(check, part))) {
        check.problem ||= NO_PART;
      }
    }
    return this.checks.filter(({ problem }) => problem !== '');
  }

  /** Gives the lead what is new. */
  public show(): readonly RoomFinding[] {
    const news = this.#findings.filter(({ state }) => state === 'new');
    this.#shown = news.map(({ id }) => id);
    return news;
  }

  /** The lead has read them, and these go to their writers. */
  public decide(isSent: (finding: RoomFinding) => boolean): void {
    this.#findings = this.#findings.map((finding) =>
      this.#shown.includes(finding.id)
        ? { ...finding, state: isSent(finding) ? 'sent' : 'dropped' }
        : finding,
    );
    this.#shown = [];
  }

  /** Waits until all is read that the writers wrote. */
  public async settle(): Promise<void> {
    const watchers = await Promise.all(this.#watchers.values());
    await Promise.all(watchers.map(async (watcher) => watcher?.settle()));
  }

  public async close(): Promise<void> {
    this.#isClosed = true;
    const watchers = await Promise.all(this.#watchers.values());
    for (const watcher of watchers) {
      watcher?.close();
    }
  }

  #add(rule: RoomCheckRule, parts: readonly string[]): void {
    const model = this.#options.findModel(rule.models);
    this.#checks.set(rule.name, { ...rule, model, parts, problem: '', unread: new Set() });
    this.#connect();
  }

  #connect(): void {
    for (const check of this.#checks.values()) {
      for (const written of this.#written) {
        const key = `${check.name} ${written.part}`;
        if (isFor(check, written.part) && !this.#watchers.has(key)) {
          if (check.problem === NO_PART) {
            check.problem = '';
          }
          this.#watchers.set(key, this.#watch(check, written));
        }
      }
    }
  }

  async #watch(
    check: OpenCheck,
    { part, plan, stream }: Written,
  ): Promise<StreamWatcher | undefined> {
    const { lookFor, models, name } = check;
    const [found] = await Promise.allSettled([check.model]);
    const model = found.status === 'fulfilled' ? found.value : undefined;
    if (model === undefined) {
      this.#fail(check, 'its model is not connected, or not allowed for this project');
      return model;
    }
    return this.#isClosed
      ? undefined
      : new StreamWatcher({
          job: {
            canStop: false,
            lookFor,
            models,
            name,
            on: ['message', 'thinking', 'tool-call'],
            watches: [],
          },
          model,
          onFailure: () => {
            check.unread.add(part);
            this.#options.onChange();
          },
          onFinding: ({ text }) => {
            const id = this.#findings.length + 1;
            this.#findings = [...this.#findings, { check: name, id, part, state: 'new', text }];
            this.#options.onChange();
          },
          onRecovery: () => {
            check.unread.delete(part);
            this.#options.onChange();
          },
          pi: this.#options.pi,
          plan,
          readsAll: true,
          stream,
        });
  }

  #fail(check: OpenCheck, problem: string): void {
    check.problem = problem;
    this.#options.onChange();
  }
}

function isFor({ parts }: OpenCheck, part: string): boolean {
  return parts.length === 0 || parts.includes(part);
}
