import type { Api, Model } from '@earendil-works/pi-ai';
import type { AgentSession } from '@earendil-works/pi-coding-agent';
import type { FleetCheckRule, FleetRules } from '@udon/config';
import type { FleetCheck, FleetFinding } from '@udon/events';
import pLimit from 'p-limit';

import type { AgentStream } from './agent-stream.ts';
import { readCheck } from './fleet-sections.ts';
import { reviewPart } from './part-review.ts';
import { StreamWatcher } from './stream-watcher.ts';
import { WHOLE_CHECK, WholeReview } from './whole-review.ts';

/** Each check reads each of its parts, so more of them cost much. */
const MAX_OWN = 4;
/** With some providers, each question is a process of its own. */
const MAX_QUESTIONS = 6;
/** A reader of the stream waits so long between two looks. */
const PAUSE_MS = 45_000;
const NO_ANSWER = 'its model gave no answer, so it did not read all';
const NO_PART = 'no part has the name that it should read';

export interface FleetChecksOptions {
  /** Gives a part what the reader of the whole found. Gives false when the lead has to decide. */
  readonly onWholeNotes: (part: string, notes: readonly string[]) => boolean;
  readonly findModel: (models: readonly string[]) => Promise<Model<Api> | undefined>;
  /** Something is new for the lead or for the screen. */
  readonly onChange: () => void;
  readonly pi: AgentSession;
  readonly rules: FleetRules;
}

interface Written {
  readonly part: string;
  readonly plan: string;
  readonly request: string;
  readonly stream: AgentStream;
}

/** A part that its writer ended. */
export interface FinishedPart {
  readonly files: Promise<string>;
  readonly part: string;
  readonly plan: string;
  readonly request: string;
}

interface OpenCheck extends FleetCheckRule {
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
export class FleetChecks {
  /** Reads all parts together at the end. */
  public readonly whole: WholeReview;
  readonly #options: FleetChecksOptions;
  readonly #checks = new Map<string, OpenCheck>();
  readonly #written: Written[] = [];
  /** By the check and the part. */
  readonly #watchers = new Map<string, Promise<StreamWatcher | undefined>>();
  readonly #closing = new AbortController();
  readonly #limit = pLimit(MAX_QUESTIONS);
  readonly #reviews: Promise<void>[] = [];
  #findings: readonly FleetFinding[] = [];
  /** What the lead reads in its turn now. */
  #shown: readonly number[] = [];
  #isClosed = false;

  public constructor(options: FleetChecksOptions) {
    this.#options = options;
    this.whole = new WholeReview(options.pi, options.rules.mayAdd, (part, notes) => {
      const state = options.onWholeNotes(part, notes) ? 'sent' : 'new';
      for (const text of notes) {
        this.#keep({ check: WHOLE_CHECK, part, state, text });
      }
    });
    for (const rule of options.rules.checks) {
      this.#add(rule, []);
    }
  }

  public get checks(): readonly FleetCheck[] {
    return [...this.#checks.values()].map(({ lookFor, name, parts, problem, unread }) => ({
      lookFor,
      name,
      parts: [...parts],
      problem: problem === '' && unread.size > 0 ? NO_ANSWER : problem,
    }));
  }

  public get findings(): readonly FleetFinding[] {
    return this.#findings;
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

  /** A part is ready, so each of its checks reads the files as they are now. */
  public review(finished: FinishedPart): void {
    for (const check of this.#checks.values()) {
      if (isFor(check, finished.part)) {
        this.#reviews.push(this.#review(check, finished));
      }
    }
  }

  /** All parts are written. Gives the checks that did not read all, so nobody takes them for a yes. */
  public listUnread(): readonly FleetCheck[] {
    for (const check of this.#checks.values()) {
      if (!this.#written.some(({ part }) => isFor(check, part))) {
        check.problem ||= NO_PART;
      }
    }
    return this.checks.filter(({ problem }) => problem !== '');
  }

  /** Gives the lead what is new. */
  public show(): readonly FleetFinding[] {
    const news = this.#findings.filter(({ state }) => state === 'new');
    this.#shown = news.map(({ id }) => id);
    return news;
  }

  /**
   * The lead is through. What a cheap check finds after that is not worth another turn, in which the
   * developer waits. Gives true when somebody strong found something.
   */
  public dropLate(): boolean {
    this.#findings = this.#findings.map((finding) =>
      finding.state === 'new' && finding.check !== WHOLE_CHECK
        ? { ...finding, state: 'dropped' }
        : finding,
    );
    return this.#findings.some(({ state }) => state === 'new');
  }

  /** The lead has read them, and these go to their writers. */
  public decide(isSent: (finding: FleetFinding) => boolean): void {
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
    await Promise.all([...this.#reviews, ...watchers.map(async (watcher) => watcher?.settle())]);
  }

  public async close(): Promise<void> {
    this.#isClosed = true;
    this.#closing.abort();
    this.whole.close();
    const watchers = await Promise.all(this.#watchers.values());
    for (const watcher of watchers) {
      watcher?.close();
    }
  }

  #add(rule: FleetCheckRule, parts: readonly string[]): void {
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
    { part, plan, request, stream }: Written,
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
          limit: async (ask) => this.#limit(ask),
          model,
          onFailure: () => {
            check.unread.add(part);
            this.#options.onChange();
          },
          onFinding: ({ text }) => {
            this.#addFinding(name, part, text);
          },
          onRecovery: () => {
            check.unread.delete(part);
            this.#options.onChange();
          },
          pauseMs: PAUSE_MS,
          pi: this.#options.pi,
          plan: { request, text: plan },
          readsAll: true,
          stream,
        });
  }

  async #review(check: OpenCheck, { files, part, plan, request }: FinishedPart): Promise<void> {
    const [found] = await Promise.allSettled([check.model]);
    const model = found.status === 'fulfilled' ? found.value : undefined;
    const text = await files;
    // Without a model, the reader of the stream says so already.
    if (model === undefined || text === '') {
      return;
    }
    const { lookFor, name } = check;
    const { signal } = this.#closing;
    const task = { files: text, lookFor, plan, request, signal };
    const notes = await this.#limit(async () => reviewPart(this.#options.pi, model, task));
    if (signal.aborted) {
      return;
    }
    if (notes === undefined) {
      // The reader of the stream can recover, and this one stays unread.
      check.unread.add(`the files of ${part}`);
      this.#options.onChange();
    }
    for (const note of notes ?? []) {
      this.#addFinding(name, part, note);
    }
  }

  #addFinding(check: string, part: string, text: string): void {
    this.#keep({ check, part, state: 'new', text });
  }

  #keep(finding: Omit<FleetFinding, 'id'>): void {
    this.#findings = [...this.#findings, { ...finding, id: this.#findings.length + 1 }];
    this.#options.onChange();
  }

  #fail(check: OpenCheck, problem: string): void {
    check.problem = problem;
    this.#options.onChange();
  }
}

function isFor({ parts }: OpenCheck, part: string): boolean {
  return parts.length === 0 || parts.includes(part);
}
