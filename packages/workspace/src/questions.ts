import { rename } from 'node:fs/promises';

import { z } from 'zod';

import type { Edits, Entries, FileChange, Trees } from './trees.ts';

const entry = z.strictObject({ content: z.string(), mode: z.string() }).nullable();

const question = z.strictObject({
  /** What the file was before both sides changed it. */
  base: entry,
  /**
   * `in-the-way` means that a private file is at this place, or that the developer keeps this place private.
   * `link-outside` means that the agent made a link that leads out of the project.
   * `many-deleted` means that the agent deleted this file and many others at once. One answer settles all of them.
   */
  kind: z.enum(['deleted', 'in-the-way', 'link-outside', 'many-deleted', 'old-text', 'same-lines']),
  /** What the side that must wait has on its disk. */
  mine: entry,
  path: z.string(),
  side: z.string(),
});

/** A file that waits for a person. Until then, each side keeps its own text. */
export type Question = Readonly<z.infer<typeof question>>;

export async function loadQuestions(file: string): Promise<readonly Question[]> {
  const saved = Bun.file(file);
  return (await saved.exists()) ? z.array(question).parse(await saved.json()) : [];
}

export async function saveQuestions(file: string, questions: readonly Question[]): Promise<void> {
  await Bun.write(`${file}.new`, JSON.stringify(questions));
  await rename(`${file}.new`, file);
}

/** Makes a question of each of these changes. */
export function hold(
  changes: readonly FileChange[],
  names: readonly string[],
  { kind, side }: Pick<Question, 'kind' | 'side'>,
): readonly Question[] {
  return changes
    .filter(({ path: name }) => names.includes(name))
    .map(({ after, before, path: name }) => ({
      base: before,
      kind,
      mine: after,
      path: name,
      side,
    }));
}

export function isAbout(first: Question, second: Question): boolean {
  return first.path === second.path && first.side === second.side;
}

interface Answer {
  /** Null deletes the file. */
  readonly content: Uint8Array | null;
  readonly open: Question;
  readonly questions: readonly Question[];
  /** The files of the main line. */
  readonly files: Entries;
}

/** Gives what an answer changes in the main line, and the questions that stay open. */
export async function settle(
  trees: Trees,
  { content, files, open, questions }: Answer,
): Promise<{ readonly edits: Edits; readonly rest: readonly Question[] }> {
  if (open.kind === 'many-deleted') {
    // The main line still has these files, so to keep them changes nothing there.
    const all = questions.filter(({ kind }) => kind === open.kind);
    const gone = content === null ? all : [];
    return {
      edits: new Map(gone.map(({ path: name }) => [name, null])),
      rest: questions.filter((one) => !all.includes(one)),
    };
  }
  const { mode } = open.mine ?? files.get(open.path) ?? open.base ?? { mode: '100644' };
  const file = content === null ? null : { content: await trees.storeContent(content), mode };
  return { edits: new Map([[open.path, file]]), rest: questions.filter((one) => one !== open) };
}
