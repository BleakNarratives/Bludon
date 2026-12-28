import path from 'node:path';

import type { Question } from './questions.ts';
import type { Entries, FileChange, Trees } from './trees.ts';

/** So many files at once are seldom what the developer asked for. */
const MANY = 20;
/** In a small project, half of the files are many too. */
const FEW = 3;
const HALF = 0.5;

/**
 * Finds the files that are gone when a side deleted many at once. A file that only moved is not
 * gone, also when its text changed on the way. `isWaiting` says that the developer still has to
 * answer about earlier ones, and then each further file waits with them.
 */
export async function findManyDeleted(
  changes: readonly FileChange[],
  readFiles: () => Promise<Entries>,
  isWaiting: boolean,
): Promise<readonly string[]> {
  const gone = findGone(changes);
  if (gone.length === 0 || gone.length >= MANY || isWaiting) {
    return gone;
  }
  if (gone.length < FEW) {
    return [];
  }
  const { size } = await readFiles();
  return gone.length >= size * HALF ? gone : [];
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

function findGone(changes: readonly FileChange[]): readonly string[] {
  const contents = new Set<string>();
  const names = new Map<string, number>();
  for (const { after, before, path: file } of changes) {
    if (before === null && after !== null) {
      const name = path.posix.basename(file);
      contents.add(after.content);
      names.set(name, (names.get(name) ?? 0) + 1);
    }
  }
  return changes
    .filter(({ after, before, path: file }) => {
      if (after !== null || before === null || contents.has(before.content)) {
        return false;
      }
      const name = path.posix.basename(file);
      const places = names.get(name) ?? 0;
      // Each new file explains one that is gone.
      names.set(name, places - 1);
      return places <= 0;
    })
    .map(({ path: file }) => file);
}
