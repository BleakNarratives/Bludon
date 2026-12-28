import path from 'node:path';

import { Deletions, findReturned } from './deletions.ts';
import type { History } from './history.ts';
import type { Line } from './line.ts';
import { findOutsideLinks } from './links.ts';
import { hold, isAbout, loadQuestions, saveQuestions } from './questions.ts';
import type { Question } from './questions.ts';
import { findNewPlaces, isAt } from './side.ts';
import type { Side } from './side.ts';
import { isSame } from './trees.ts';
import type { Edits, Entry, FileChange, Trees } from './trees.ts';

/** A side that changes all the time must not keep the sync busy for ever. */
const ROUNDS = 20;

/** What each side has in a file that waits for an answer. Null means that the file is not there. */
export interface FileVersions {
  readonly base: Uint8Array | null;
  /** The text of the side that waits. */
  readonly mine: Uint8Array | null;
  /** The text of all others. */
  readonly theirs: Uint8Array | null;
}

export interface Place {
  readonly side: Side;
  readonly history: History;
}

export interface EngineParts {
  readonly trees: Trees;
  readonly places: readonly Place[];
  readonly file: string;
  readonly main: Line;
  /** The tree of a job without files. */
  readonly empty: string;
  readonly questions: readonly Question[];
  /** Runs after each sync, when all sides have the same files. */
  readonly onEqual: (questions: readonly Question[]) => Promise<void>;
}

/**
 * Puts the changes of all sides in one order. The main line holds the result.
 * The record is always saved before a folder changes, so a crash loses nothing: the next start
 * finds a folder that is partly changed, and those changes are in the main line already.
 */
export class Engine {
  readonly #parts: EngineParts;
  readonly #deletions: Deletions;
  #questions: readonly Question[];
  #queue: Promise<unknown> = Promise.resolve();

  public constructor(parts: EngineParts) {
    this.#parts = parts;
    this.#deletions = new Deletions(parts.trees);
    this.#questions = parts.questions;
  }

  public get questions(): readonly Question[] {
    return this.#questions;
  }

  get #main(): string {
    return this.#parts.main.tree ?? this.#parts.empty;
  }

  public async sync(changed: readonly Place[]): Promise<void> {
    return this.inOrder(async () => {
      await this.#makeEqual(changed);
      await this.#parts.onEqual(this.#questions);
    });
  }

  /** Runs work that uses the record when no sync does. */
  public async inOrder<T>(work: () => Promise<T>): Promise<T> {
    const before = this.#queue;
    const done = Promise.withResolvers<true>();
    this.#queue = done.promise;
    await before;
    try {
      return await work();
    } finally {
      done.resolve(true);
    }
  }

  public async idle(): Promise<void> {
    return this.inOrder(async () => {
      // Whatever came before has ended now.
    });
  }

  public async read(question: Question): Promise<FileVersions> {
    const { trees } = this.#parts;
    const load = (entry: Entry | null | undefined): Uint8Array | null =>
      entry ? trees.readContent(entry.content) : null;
    const main = await trees.list(this.#main);
    return {
      base: load(question.base),
      mine: load(question.mine),
      theirs: load(main.get(question.path)),
    };
  }

  public async answer(question: Question, content: Uint8Array | null): Promise<void> {
    const { places, trees } = this.#parts;
    return this.inOrder(async () => {
      await this.#makeEqual(places);
      const open = this.#questions.find((one) => isAbout(one, question));
      if (open === undefined) {
        return;
      }
      const main = await trees.list(this.#main);
      const { mode } = open.mine ?? main.get(open.path) ?? open.base ?? { mode: '100644' };
      const entry = content === null ? null : { content: await trees.storeContent(content), mode };
      await this.#settle([open], new Map([[open.path, entry]]));
    });
  }

  /** Answers for many deleted files. One that the agent deleted since then is not in `names`, and still waits. */
  public async answerDeleted(names: readonly string[], isYes: boolean): Promise<void> {
    return this.inOrder(async () => {
      await this.#makeEqual(this.#parts.places);
      const settled = this.#questions.filter(
        (one) => one.kind === 'many-deleted' && names.includes(one.path),
      );
      // The main line still has these files, so a no changes nothing there.
      await this.#settle(settled, new Map(isYes ? settled.map((one) => [one.path, null]) : []));
    });
  }

  async #settle(settled: readonly Question[], edits: Edits): Promise<void> {
    const rest = this.#questions.filter((one) => !settled.includes(one));
    await this.#save(await this.#parts.trees.edit(this.#main, edits), rest, 'answer');
    await this.#makeEqual([]);
    await this.#parts.onEqual(this.#questions);
  }

  async #makeEqual(changed: readonly Place[]): Promise<void> {
    for (const place of changed) {
      await this.#take(place);
    }
    for (let round = 0; round < ROUNDS; round += 1) {
      let isEqual = true;
      for (const place of this.#parts.places) {
        isEqual = (await this.#give(place)) && isEqual;
      }
      if (isEqual) {
        return;
      }
    }
    throw new Error('The files change faster than Udon can sync them.');
  }

  /** Brings the changes of one side into the main line. */
  async #take({ history, side }: Place): Promise<void> {
    const known = history.tree();
    const now = await side.read(known);
    if (now === known) {
      return;
    }
    const { trees } = this.#parts;
    const back = await findReturned(trees, this.#questions, { now, side: side.name });
    const waiting = this.#questions.filter((question) => !back.includes(question));
    const last = await trees.edit(known, new Map(back.map((one) => [one.path, one.base])));
    const { change, updated } = await this.#setWaitingApart(side.name, waiting, [last, now]);
    const { questions, tree } = await this.#merge({ history, side }, last, change);
    await this.#save(tree, [...updated, ...questions], side.name);
    history.add(now, 'sent');
  }

  /** A file with an open question stays out of the main line, whatever its side does with it. */
  async #setWaitingApart(
    side: string,
    questions: readonly Question[],
    [last, now]: readonly [string, string],
  ): Promise<{ readonly change: string; readonly updated: readonly Question[] }> {
    const { trees } = this.#parts;
    const waiting = questions.filter((question) => question.side === side);
    if (waiting.length === 0) {
      return { change: now, updated: questions };
    }
    const [before, after] = await Promise.all([trees.list(last), trees.list(now)]);
    const kept = new Map(waiting.map(({ path: name }) => [name, before.get(name) ?? null]));
    const updated = questions.map((question) => {
      const entry = after.get(question.path) ?? null;
      const isOther = question.side === side && !isSame(entry, before.get(question.path));
      return isOther ? { ...question, mine: entry } : question;
    });
    return { change: await trees.edit(now, kept), updated };
  }

  async #merge(
    { history, side }: Place,
    base: string,
    change: string,
  ): Promise<{ readonly tree: string; readonly questions: readonly Question[] }> {
    const { trees } = this.#parts;
    const changes = await trees.compare(base, change);
    const links = side.isDeveloper ? [] : findOutsideLinks(trees, changes);
    const isWaiting = this.#questions.some(({ kind }) => kind === 'many-deleted');
    const deleted = side.isDeveloper
      ? []
      : await this.#deletions.find({ changes, from: base, isWaiting, to: change });
    const questions = [
      ...hold(changes, await history.findOldTexts(changes), { kind: 'old-text', side: side.name }),
      ...hold(changes, links, { kind: 'link-outside', side: side.name }),
      ...hold(changes, deleted, { kind: 'many-deleted', side: side.name }),
    ];
    const clean = await trees.edit(change, new Map(questions.map((one) => [one.path, one.base])));
    if (this.#main === base) {
      return { questions, tree: clean };
    }
    const { conflicts, tree } = await trees.merge(base, this.#main, clean);
    const main = await trees.list(tree);
    const asked = conflicts.map((conflict): Question => ({
      base: conflict.base,
      kind: conflict.theirs !== null && main.has(conflict.path) ? 'same-lines' : 'deleted',
      mine: conflict.theirs,
      path: conflict.path,
      side: side.name,
    }));
    return { questions: [...questions, ...asked], tree };
  }

  /** Writes the main line to one side. Gives false when the side changed in the meantime. */
  async #give(place: Place): Promise<boolean> {
    const { history, side } = place;
    const { trees } = this.#parts;
    const own: Edits = new Map(
      this.#questions
        .filter((question) => question.side === side.name)
        .map((question) => [question.path, question.mine]),
    );
    const wanted = await trees.edit(this.#main, own);
    const last = history.tree();
    if (wanted === last) {
      return true;
    }
    const changes = await trees.compare(last, wanted);
    const isNew = changes.some(({ before }) => before === null);
    const newPlaces = isNew ? findNewPlaces(changes, await trees.list(last)) : [];
    const result = await side.write({ from: last, newPlaces, to: wanted });
    if (result.kind === 'written') {
      history.add(wanted, 'received');
      return true;
    }
    await this.#take(place);
    if (result.kind === 'in-the-way' && history.tree() === last) {
      // The side knows nothing new, so git ignores what is there.
      await this.#askAboutTaken(side.name, changes, result.places);
    }
    return false;
  }

  async #askAboutTaken(
    side: string,
    changes: readonly FileChange[],
    places: readonly string[],
  ): Promise<void> {
    const taken = changes.filter(
      ({ before, path: name }) => before === null && places.some((place) => isAt(name, place)),
    );
    const questions = taken.map(({ path: name }): Question => ({
      base: null,
      kind: 'in-the-way',
      mine: null,
      path: name,
      side,
    }));
    await this.#save(this.#main, [...this.#questions, ...questions], side);
  }

  async #save(main: string, questions: readonly Question[], author: string): Promise<void> {
    const { file, trees } = this.#parts;
    const files = questions.length === 0 ? new Map<string, Entry>() : await trees.list(main);
    // Both sides can come to the same text by themselves. Then there is nothing to ask.
    const open = questions.filter(({ mine, path: name }) => !isSame(mine, files.get(name)));
    const isOther = JSON.stringify(open) !== JSON.stringify(this.#questions);
    if (isOther) {
      await saveQuestions(file, open);
      this.#questions = open;
    }
    if (main !== this.#main) {
      this.#parts.main.add(main, author);
    }
  }
}

/** Opens the main line and the questions that a job had the last time. */
export async function openEngine(
  parts: Pick<EngineParts, 'empty' | 'onEqual' | 'places' | 'trees'>,
  state: string,
): Promise<Engine> {
  const file = path.join(state, 'questions.json');
  const main = parts.trees.openLine('refs/udon/main');
  const questions = await loadQuestions(file);
  return new Engine({ ...parts, file, main, questions });
}
