import { readDecisions } from '@udon/events';
import type { Decision, UdonEvent } from '@udon/events';
import type { JobRecord, SessionRow } from '@udon/workspace';

import type { Changed } from './decision-agent.ts';
import { writeDecisionNotice } from './decision-notice.ts';
import { findLostTests } from './lost-tests.ts';
import { toPlainLine } from './work.ts';

/** The screen shows these lines. The files have the rest. */
const MAX_LINES = 40;
const STOPPED = 'Udon closed before the change was done. Nothing changed.';
const ABOUT_TESTS = /\b(?:skip|test)/iu;

export type NewDecision = Partial<Pick<Decision, 'files' | 'lines'>> &
  Pick<Decision, 'basis' | 'memory' | 'proof' | 'reason' | 'title' | 'ways'>;

export interface Change {
  /** The decisions that it carries out, as the agent named them. */
  readonly ids: readonly string[];
  readonly file: string;
  readonly lines: readonly string[];
}

export interface DecisionsOptions {
  readonly onEvent: (event: UdonEvent) => void;
  readonly record: Pick<JobRecord, 'findDecisions' | 'saveDecisions'>;
  readonly row: Pick<SessionRow, 'id'>;
}

/** The choices that the agent made without the developer. They stay with the session. */
export class Decisions {
  readonly #options: DecisionsOptions;
  #all: readonly Decision[];
  /** The developer hears of a decision at the end of the turn. */
  #shown: number;
  /** The files that changed in this turn. */
  #changed: ReadonlySet<string> = new Set();
  /** The ids of those that a fleet named. No other one ever gives way to words of a fleet. */
  readonly #ofFleets = new Set<string>();

  public constructor(options: DecisionsOptions) {
    this.#options = options;
    const kept = readDecisions(options.record.findDecisions(options.row.id) ?? '[]');
    // The last session closed in the middle of a change, so the files are as they were.
    this.#all = kept.map((one) => (one.state === 'changes' ? reopen(one, STOPPED) : one));
    this.#shown = this.#all.length;
  }

  public get history(): readonly UdonEvent[] {
    return this.#all.length === 0 ? [] : [{ decisions: [...this.#all], type: 'decisions' }];
  }

  /** The titles of all decisions, also of those that the developer has not seen. */
  public get titles(): readonly string[] {
    return this.#all.map(({ title }) => title);
  }

  public get hasChanges(): boolean {
    return this.#changed.size > 0;
  }

  /** Gives what the main agent has to hear with its next message. */
  public startTurn(): string {
    this.#changed = new Set();
    const news = this.#all.filter(({ agentKnows }) => !agentKnows);
    this.#update(
      news.map(({ id }) => id),
      (one) => ({ ...one, agentKnows: true }),
    );
    return writeDecisionNotice(news);
  }

  /** Gives the id of the decision. The agent names it when it changes a file. */
  public add(decision: NewDecision): string {
    const id = `D${this.#all.length + 1}`;
    this.#all = [
      ...this.#all,
      {
        files: [],
        lines: [],
        ...decision,
        agentKnows: true,
        at: 0,
        id,
        news: '',
        state: 'open',
      },
    ];
    this.#save();
    return id;
  }

  /**
   * A fleet names a decision. The same title is the same decision, and the last word about it
   * counts, but an answer of the developer stays. It never touches a decision from somewhere else:
   * the yes to a memory must save what the screen shows, and nobody may talk away what Udon found.
   */
  public addOfFleet(decision: NewDecision): void {
    const before = this.#all.findLast(
      ({ id, title }) => this.#ofFleets.has(id) && toKey(title) === toKey(decision.title),
    );
    if (before === undefined) {
      this.#ofFleets.add(this.add(decision));
      return;
    }
    if (toKey(before.ways[before.at] ?? '') === toKey(decision.ways[0] ?? '')) {
      return;
    }
    if (before.state === 'open') {
      const files = [...new Set([...before.files, ...(decision.files ?? [])])];
      this.#update([before.id], (one) => ({ ...one, lines: [], ...decision, at: 0, files }));
      this.#tell();
    } else {
      this.#ofFleets.add(this.add(decision));
    }
  }

  public noteChange({ file, ids: named, lines }: Change): void {
    const ids = this.#leaveOutMemories(named);
    this.#changed = new Set([...this.#changed, file]);
    this.#update(ids, (one) => ({
      ...one,
      // The result was about the text before this change.
      ...(one.basis === 'tried' && ({ basis: 'guess', proof: '' } as const)),
      files: [...new Set([...one.files, file])],
      lines: [...one.lines, ...lines].slice(0, MAX_LINES),
    }));
    this.#noteLostTests({ file, ids, lines });
  }

  /** The command ended well, and the agent says that it shows these decisions to be right. */
  public noteTry(ids: readonly string[], command: string): void {
    this.#update(this.#leaveOutMemories(ids), (one) =>
      one.basis === 'unsaid' ? one : { ...one, basis: 'tried', proof: command },
    );
  }

  /** The developer wants it as it is. */
  public keep(ids: readonly string[]): void {
    this.#update(ids, (one) => ({ ...one, state: 'kept' }));
    this.#tell();
  }

  public find(id: string): Decision | undefined {
    return this.#all.find((one) => one.id === id);
  }

  public others(id: string): readonly Decision[] {
    return this.#all.filter((one) => one.id !== id);
  }

  /** An agent goes another way now. */
  public startChange(id: string): void {
    this.#update([id], (one) => ({ ...one, news: 'waits', state: 'changes' }));
    this.#tell();
  }

  public noteStep(id: string, step: string): void {
    this.#update([id], (one) => ({ ...one, news: toPlainLine(step) }));
    this.#tell();
  }

  /** Nothing changed, and this says why. */
  public endChange(id: string, reason: string): void {
    this.#update([id], (one) => reopen(one, toPlainLine(reason)));
    this.#tell();
  }

  public finishChange(id: string, way: string, { files, lines }: Changed): void {
    const { removed, skipped } = findLostTests(lines);
    const lost = [...removed, ...skipped];
    this.#update([id], (one) => {
      const ways = one.ways.includes(way) ? one.ways : [...one.ways, way];
      return {
        ...one,
        agentKnows: false,
        at: ways.indexOf(way),
        files: [...files],
        lines: lines.slice(0, MAX_LINES),
        news: lost.length === 0 ? '' : `This change took away a test: ${lost.join('  ')}`,
        proof: '',
        state: 'yours',
        ways,
      };
    });
    this.#tell();
  }

  /** The developer chose what stays in the memory. No file of the project changed. */
  public finishMemory(
    id: string,
    way: string,
    result: Pick<Decision, 'lines' | 'memory' | 'news'>,
  ): void {
    this.#update([id], (one) => {
      const ways = one.ways.includes(way) ? one.ways : [...one.ways, way];
      return { ...one, ...result, at: ways.indexOf(way), state: 'yours', ways };
    });
    this.#tell();
  }

  /** Shows all decisions to the developer. */
  public show(): void {
    if (this.#shown < this.#all.length) {
      this.#shown = this.#all.length;
      this.#tell();
    }
  }

  /** The screen must show exactly what a yes to a memory saves, and no work of the agent beside it. */
  #leaveOutMemories(ids: readonly string[]): readonly string[] {
    const memories = new Set(this.#all.filter(({ memory }) => memory).map(({ id }) => id));
    return ids.filter((id) => !memories.has(id));
  }

  #update(ids: readonly string[], change: (decision: Decision) => Decision): void {
    const wanted = new Set(ids);
    this.#all = this.#all.map((one) => (wanted.has(one.id) ? change(one) : one));
    this.#save();
  }

  /** Nobody must find out later that a test does not run any more. */
  #noteLostTests({ file, ids, lines }: Change): void {
    const isSaid = this.#all.some(
      ({ id, reason, title }) => ids.includes(id) && ABOUT_TESTS.test(`${title} ${reason}`),
    );
    if (isSaid) {
      return;
    }
    const { removed, skipped } = findLostTests(lines);
    for (const [tests, title, ways] of [
      [skipped, 'A test is skipped now', ['skip the test', 'make the test pass']],
      [removed, 'A test is gone', ['remove the test', 'keep the test']],
    ] as const) {
      const [proof] = tests;
      if (proof !== undefined) {
        const id = this.add({
          basis: 'unsaid',
          proof,
          reason: 'The agent did not say this. Udon saw it in the change.',
          title: tests.length === 1 ? title : `${title}, and ${tests.length - 1} more`,
          ways: [...ways],
        });
        this.#update([id], (one) => ({ ...one, files: [file], lines: findLines(lines, tests) }));
      }
    }
  }

  #save(): void {
    const { record, row } = this.#options;
    record.saveDecisions(row.id, JSON.stringify(this.#all));
  }

  #tell(): void {
    this.#options.onEvent({ decisions: this.#all.slice(0, this.#shown), type: 'decisions' });
  }
}

function findLines(lines: readonly string[], tests: readonly string[]): string[] {
  return lines.filter((line) => tests.some((text) => line.includes(text))).slice(0, MAX_LINES);
}

/** Two agents write the same words with other signs around them. */
function toKey(text: string): string {
  return text
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function reopen(decision: Decision, news: string): Decision {
  return { ...decision, news, state: 'open' };
}
