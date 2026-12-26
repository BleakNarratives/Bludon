import { setTimeout } from 'node:timers/promises';

import type { RoomFinding, RoomPart, UdonEvent, Usage } from '@udon/events';
import pLimit from 'p-limit';

import type { WriterOptions } from './open-writer.ts';
import { RoomChecks } from './room-checks.ts';
import type { RoomChecksOptions } from './room-checks.ts';
import { readFiles, readOrderText } from './room-sections.ts';
import type { Section } from './room-sections.ts';
import { writeOrder, writePart, writeTask } from './room-text.ts';
import type { LeadNews, WriterNews } from './room-text.ts';
import { RoomWriter } from './room-writer.ts';

/** More at once would only wait for the provider and for the computer. */
const MAX_WRITERS = 8;
/** So long the end waits for the checks. */
const SETTLE_MS = 20_000;

export interface TeamOptions extends WriterOptions {
  readonly checks: Omit<RoomChecksOptions, 'onChange'>;
  readonly onChange: () => void;
  readonly onEvent: (event: UdonEvent) => void;
  readonly request: string;
}

/** The agents that write the parts of one request at the same moment. */
export class RoomTeam {
  readonly #options: TeamOptions;
  readonly #checks: RoomChecks;
  readonly #limit = pLimit(MAX_WRITERS);
  readonly #writers = new Map<string, RoomWriter>();
  /** The parts whose question the lead knows. */
  readonly #asked = new Set<string>();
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
    this.#checks = new RoomChecks({ ...options.checks, onChange: this.#change });
  }

  /** What the agents see that read along. */
  public get checks(): Pick<RoomChecks, 'checks' | 'findings' | 'hasNews'> {
    return this.#checks;
  }

  public get parts(): readonly RoomPart[] {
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
      // The room goes on until such a check has read it.
      this.#orders += this.#checks.take(name, text) ? 1 : 0;
    } else if (kind === 'part') {
      this.#start(name, text);
    } else {
      this.#order(name, text);
    }
  }

  /** Waits until the lead has something to decide. */
  public async waitForNews(): Promise<void> {
    while (this.#listOpenQuestions().length === 0 && !this.#checks.hasNews) {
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
  async #settle(): Promise<false> {
    // The time must not keep the process alive when the work is over.
    await Promise.race([this.#checks.settle(), setTimeout(SETTLE_MS, undefined, { ref: false })]);
    return false;
  }

  #listOpenQuestions(): readonly RoomWriter[] {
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
    const writer = new RoomWriter(
      this.#options,
      { files, name },
      {
        limit: this.#limit,
        onChange: this.#change,
        onEvent,
        onStart: (stream) => {
          this.#checks.follow({ part: name, plan: writePart(contract, task), stream });
        },
      },
    );
    this.#writers.set(name, writer);
    this.#orders += 1;
    writer.tell(writeTask({ contract, files, name, request, task }), task);
  }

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

  #findFindings(ids: readonly number[]): readonly RoomFinding[] {
    return this.#checks.findings.filter(({ id }) => ids.includes(id));
  }
}
