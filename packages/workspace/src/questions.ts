import { rename } from 'node:fs/promises';

import { z } from 'zod';

const entry = z.strictObject({ content: z.string(), mode: z.string() }).nullable();

const question = z.strictObject({
  /** What the file was before both sides changed it. */
  base: entry,
  /**
   * `in-the-way` means that a private file is at this place, or that the developer keeps this place private.
   * `link-outside` means that the agent made a link that leads out of the project.
   */
  kind: z.enum(['deleted', 'in-the-way', 'link-outside', 'old-text', 'same-lines']),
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
