import type { Question } from './questions.ts';
import type { FileChange, Trees } from './trees.ts';

/** So many files at once are seldom what the developer asked for. */
const MANY = 20;
/** In a small project, half of the files are many too. */
const FEW = 3;
const HALF = 0.5;
/** A slow command deletes its files in several steps, and Udon looks after each second. */
const TOGETHER_MS = 60_000;

interface Request {
  readonly changes: readonly FileChange[];
  readonly from: string;
  readonly to: string;
  /** The developer still has to answer about earlier ones. Then each further file waits too. */
  readonly isWaiting: boolean;
}

/** Finds out when the agent deletes many files at once. This is for accidents: the wall is the sandbox. */
export class Deletions {
  readonly #trees: Trees;
  #recent: readonly { readonly at: number; readonly count: number }[] = [];

  public constructor(trees: Trees) {
    this.#trees = trees;
  }

  /** Gives the files that must wait. */
  public async find({ changes, from, isWaiting, to }: Request): Promise<readonly string[]> {
    if (changes.every(({ after }) => after !== null)) {
      return [];
    }
    const [moved, files] = await Promise.all([
      this.#trees.findDeleted(from, to),
      this.#trees.list(to),
    ]);
    const deleted = new Set(moved);
    const contents = new Set(Array.from(files.values(), ({ content }) => content));
    // A copy that is still there says that nothing is lost.
    const gone = changes
      .filter(({ before, path: name }) => deleted.has(name) && !contents.has(before?.content ?? ''))
      .map(({ path: name }) => name);
    const now = performance.now();
    this.#recent = this.#recent.filter(({ at }) => now - at < TOGETHER_MS);
    const total = this.#recent.reduce((sum, { count }) => sum + count, gone.length);
    const isMany = total >= MANY || (total >= FEW && total >= (files.size + total) * HALF);
    if (gone.length === 0 || isWaiting || isMany) {
      return gone;
    }
    this.#recent = [...this.#recent, { at: now, count: gone.length }];
    return [];
  }
}

/**
 * A tool can delete many files and write them again a moment later. Then nothing is gone, and the
 * new text is a change like each other. Gives the questions that this settles.
 */
export async function findReturned(
  trees: Trees,
  questions: readonly Question[],
  { now, side }: { readonly now: string; readonly side: string },
): Promise<readonly Question[]> {
  const gone = questions.filter((one) => one.side === side && one.kind === 'many-deleted');
  if (gone.length === 0) {
    return [];
  }
  const files = await trees.list(now);
  return gone.filter((question) => files.has(question.path));
}
