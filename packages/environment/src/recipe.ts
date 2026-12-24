import { z } from 'zod';

/** In git, so a teammate can read it and every sandbox starts in the same way. */
export const RECIPE_FILE = '.udon/environment.yaml';

const toolName = z.string().regex(/^[\w@][\w@:/.-]*$/u, 'This is no name of a tool');
/** YAML reads 3.10 as the number 3.1, so a version with a point needs quotes. */
const version = z.union([z.string().regex(/^[\w.+-]+$/u), z.int()], {
  error: 'This is no version. Write one with a point in quotes, for example "3.10"',
});

const recipe = z.strictObject({
  /** Proves that the project works. `udon environment` runs it. */
  check: z.string().min(1).optional(),
  install: z
    .strictObject({
      run: z.string().min(1),
      /** Files and patterns. The command runs again when one of these files changes. */
      'when-changed': z.array(z.string().min(1)).default([]),
    })
    .optional(),
  /** Packages of Debian or Ubuntu. */
  system: z
    .array(z.string().regex(/^[a-z\d][a-z\d+.-]*$/u, 'This is no name of a package'))
    .default([]),
  /** Each tool with its version. The names are those of mise. */
  tools: z.record(toolName, version).default({}),
});

/**
 * What a person does not see. YAML starts a new line at a lonely carriage return, so a command
 * could hide behind a comment.
 */
const HIDDEN = /\r(?!\n)|[^\P{Cc}\r\n\t]|[\p{Cf}\u2028\u2029]/u;

/** How a sandbox gets what the project needs. */
export type Recipe = Readonly<z.infer<typeof recipe>>;

export function readRecipe(text: string): Recipe {
  if (HIDDEN.test(text)) {
    throw new Error(`${RECIPE_FILE} has a hidden character, so nobody can see what it runs.`);
  }
  const result = recipe.safeParse(parse(text));
  if (!result.success) {
    throw new Error(`${RECIPE_FILE} is not valid:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}

function parse(text: string): unknown {
  try {
    return Bun.YAML.parse(text) ?? {};
  } catch (error) {
    throw new Error(`${RECIPE_FILE} is no valid YAML.`, { cause: error });
  }
}
