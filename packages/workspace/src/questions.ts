import { rename } from 'node:fs/promises';

import { z } from 'zod';

import type { FileChange } from './trees.ts';

const entry = z.strictObject({ content: z.string(), mode: z.string() }).nullable();

const question = z.strictObject({
  /** What the file was before both sides changed it. */
  base: entry,
  /**
   * `in-the-way` means that a private file is at this place, or that the developer keeps this place private.
   * `link-outside` means that the agent made a link that leads out of the project.
   * `many-deleted` means that the agent deleted this file and many others at once. One answer settles all that the developer saw.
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
