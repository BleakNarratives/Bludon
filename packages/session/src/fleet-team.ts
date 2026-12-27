import { setTimeout } from 'node:timers/promises';

import type { FleetFinding, FleetPart, UdonEvent, Usage } from '@udon/events';
import pLimit from 'p-limit';

import { FleetChecks } from './fleet-checks.ts';
import type { FleetChecksOptions } from './fleet-checks.ts';
import { readFiles, readOrderText } from './fleet-sections.ts';
import type { Section } from './fleet-sections.ts';
import { writeOrder, writePart, writeRepair, writeTask } from './fleet-text.ts';
import type { LeadNews, WriterNews } from './fleet-text.ts';
import { FleetWriter } from './fleet-writer.ts';
import type { WriterOptions } from './open-writer.ts';
import { isTestPart, readPart, readParts } from './part-review.ts';

/** More at once would only wait for the provider and for the computer. */
const MAX_WRITERS = 12;
/** So long the end waits for the checks. */
const SETTLE_MS = 10_000;

export interface TeamOptions extends WriterOptions {
  readonly checks: Omit<FleetChecksOptions, 'onChange' | 'onWholeNotes'>;
  readonly onChange: () => void;
  readonly onEvent: (event: UdonEvent) => void;
  readonly request: string;
}

/** The agents that write the parts of one request at the same moment. */
export class FleetTeam {
  readonly #options: TeamOptions;
  readonly #checks: FleetChecks;
  readonly #limit = pLimit(MAX_WRITERS);
  readonly #writers = new Map<string, FleetWriter>();
  /** The parts whose question the lead knows. */
  readonly #asked = new Set<string>();
  /** The parts whose files the checks have read. */
  readonly #reviewed = new Set<string>();
  /** The lead wrote its whole plan. */
  #isPlanned = false;
  readonly #unknown: string[] = [];
  /** What the developer said to a writer since the last news. */
  readonly #told: WriterNews[] = [];
  /** The findings that the lead gave to a writer in this turn. */
  readonly #sent = new Set<number>();
  /** The parts that got an order in this turn, without a word about findings. */
  readonly #ordered = new Set<string>();
  #contract = '';
  #orders = 0;
  #wake = Promise.withResolvers<boolean>();

  public constructor(options: TeamOptions) {
    this.#options = options;
    this.#checks = new FleetChecks({
      ...options.checks,
      onChange: this.#change,
      onWholeNotes: this.#repair,
    });
  }

  /** What the agents see that read along. */
  public get checks(): Pick<FleetChecks, 'checks' | 'dropLate' | 'findings' | 'whole'> {
    return this.#checks;
  }

  public get parts(): readonly FleetPart[] {
    return [...this.#writers.values()].map(({ part }) => part);
  }

  public get isEmpty(): boolean {
    return this.#writers.size === 0;
  }

  /** Nobody works, and nobody is about to. */
  public get isReady(): boolean {
    return this.#writers.values().every(({ isBusy }) => !isBusy);
  }

  /** How often somebody got work. */
  public get orders(): number {
    return this.#orders;
  }

  public get usage(): readonly Usage[] {
    return [...this.#writers.values()].flatMap(({ usage }) => usage ?? []);
  }

  /** Gives one agent what the developer says to it. Gives false when no agent has this name. */
  public say(name: string, text: string): boolean {
    const writer = this.#writers.get(name);
    if (writer !== undefined) {
      this.#orders += 1;
      this.#asked.delete(name);
      this.#told.push({ name, text });
      writer.say(text);
    }
    return writer !== undefined;
  }

  /** Carries out what the lead wrote. */
  public take({ kind, name, text }: Section): void {
    if (kind === 'contract') {
      this.#contract = text;
    } else if (kind === 'check') {
      // The fleet goes on until such a check has read it.
      this.#orders += this.#checks.take(name, text) ? 1 : 0;
    } else if (kind === 'part') {
      this.#start(name, text);
    } else {
      this.#order(name, text);
    }
  }

  /**
   * Waits until the lead has something to decide. A finding waits until all parts are ready, because
   * each turn of the lead is expensive, and most findings are wrong or the writer repairs them itself.
   */
  public async waitForNews(): Promise<void> {
    while (this.#listOpenQuestions().length === 0) {
      const wake = this.#wake.promise;
      const goesOn = await (this.isReady ? Promise.race([wake, this.#settle()]) : wake);
      if (!goesOn) {
        break;
      }
    }
  }

  /** The lead read the last news, and what it did not send on is dropped. */
  public endTurn(): void {
    this.#checks.decide(({ id, part }) => this.#sent.has(id) || this.#ordered.has(part));
    this.#sent.clear();
    this.#ordered.clear();
    this.#isPlanned = true;
    this.#reviewWhole();
  }

  /** The developer has something to say, so nobody waits any more. */
  public hurry(): void {
    this.#wake.resolve(false);
    this.#wake = Promise.withResolvers();
  }

  /** What the lead has to know now. */
  public takeNews(): Omit<LeadNews, 'hasMessage' | 'isLast'> {
    const { isReady } = this;
    const all = [...this.#writers.values()];
    // When all others are ready, a question without an answer comes again.
    const asking = isReady
      ? all.filter(({ part }) => part.state === 'asks')
      : this.#listOpenQuestions();
    for (const { part } of asking) {
      this.#asked.add(part.name);
    }
    return {
      findings: this.#checks.show(),
      questions: asking.map(({ part }) => ({ name: part.name, text: part.problem })),
      ...(isReady && {
        reports: all
          .filter(({ part }) => part.state === 'done' || part.state === 'failed')
          .map(({ part, report }) => ({ name: part.name, text: report })),
      }),
      stopped: all.filter(({ part }) => part.state === 'stopped').map(({ part }) => part.name),
      told: this.#told.splice(0),
      unknown: this.#unknown.splice(0),
      unread: isReady ? this.#checks.listUnread() : [],
    };
  }

  /** Stops one agent, or all of them. */
  public async stop(name?: string): Promise<void> {
    const writers = [...this.#writers.values()].filter(
      ({ isBusy, part }) => isBusy && (name === undefined || part.name === name),
    );
    await Promise.all(writers.map(async (writer) => writer.stop()));
  }

  public async close(): Promise<void> {
    this.hurry();
    await Promise.all([
      this.#checks.close(),
      ...this.#writers.values().map(async (writer) => writer.close()),
    ]);
  }

  readonly #change = (): void => {
    this.#options.onChange();
    this.#wake.resolve(true);
    this.#wake = Promise.withResolvers();
  };

  /** Gives false when there is nothing more to wait for. */
  async #settle(): Promise<boolean> {
    // The time must not keep the process alive when the work is over.
    const limit = setTimeout(SETTLE_MS, undefined, { ref: false });
    await Promise.all([Promise.race([this.#checks.settle(), limit]), this.#checks.whole.settle()]);
    // What the reader of the whole found can give the writers new work.
    return !this.isReady;
  }

  #listOpenQuestions(): readonly FleetWriter[] {
    return [...this.#writers.values()].filter(
      ({ part }) => part.state === 'asks' && !this.#asked.has(part.name),
    );
  }

  #start(name: string, task: string): void {
    const taken = new Set(this.parts.flatMap(({ files }) => files));
    const files = readFiles(task).filter((file) => !taken.has(file));
    // A model that starts its answer again writes the same parts again.
    if (this.#writers.has(name) || files.length === 0) {
      return;
    }
    const contract = this.#contract;
    const { onEvent, request } = this.#options;
    const writer = new FleetWriter(
      this.#options,
      { files, name },
      {
        limit: this.#limit,
        onChange: () => {
          this.#review(name, writePart(contract, task));
          this.#reviewWhole();
          this.#change();
        },
        onEvent,
        onStart: (stream) => {
          this.#checks.follow({ part: name, plan: writePart(contract, task), request, stream });
        },
      },
    );
    this.#writers.set(name, writer);
    this.#orders += 1;
    writer.tell(writeTask({ contract, files, name, request, task }), task);
  }

  /** Once, at the first end of a part. After that, the lead looks at what it orders itself. */
  #review(name: string, plan: string): void {
    const part = this.#writers.get(name)?.part;
    if (part?.state === 'done' && !this.#reviewed.has(name)) {
      this.#reviewed.add(name);
      const { place, request } = this.#options;
      const files = readPart(place, part.files);
      this.#checks.review({ files, part: name, plan, request });
    }
  }

  /** The code and the tests, each as soon as it is there. Nobody waits for the other. */
  #reviewWhole(): void {
    const { place, request } = this.#options;
    const { code = [], tests = [] } = Object.groupBy(this.parts, (part) =>
      isTestPart(part) ? 'tests' : 'code',
    );
    if (!this.#isPlanned || code.length === 0) {
      return;
    }
    const task = { isAlone: code.length === 1, plan: this.#contract, request };
    for (const [kind, parts] of [['code', code] as const, ['tests', tests] as const]) {
      if (parts.length > 0 && parts.every(({ state }) => state === 'done')) {
        const read = async (): Promise<string> => readParts(place, parts);
        this.#checks.whole.start(kind, read, task);
      }
    }
  }

  /** It is as strong as the lead, so its notes go straight to the writers, all at the same moment. */
  readonly #repair = (name: string, notes: readonly string[]): boolean => {
    const writer = this.#writers.get(name);
    if (writer !== undefined) {
      this.#orders += 1;
      writer.tell(writeRepair(notes), notes.map((note) => `- ${note}`).join('\n'));
    }
    return writer !== undefined;
  };

  #order(name: string, text: string): void {
    this.#orders += 1;
    const writer = this.#writers.get(name);
    if (writer === undefined) {
      this.#unknown.push(name);
      return;
    }
    this.#asked.delete(name);
    const order = readOrderText(text);
    const findings = this.#findFindings(order.findings ?? []);
    for (const { id } of findings) {
      this.#sent.add(id);
    }
    if (order.findings === undefined) {
      this.#ordered.add(name);
    }
    const all = [order.text, ...findings.map((finding) => `- ${finding.text}`)];
    const shown = all.filter((one) => one !== '').join('\n');
    writer.tell(writeOrder(shown), shown);
  }

  #findFindings(ids: readonly number[]): readonly FleetFinding[] {
    return this.#checks.findings.filter(({ id }) => ids.includes(id));
  }
}
