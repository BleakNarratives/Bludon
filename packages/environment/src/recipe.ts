import { z } from 'zod';

/** In git, so a teammate can read it and every sandbox starts in the same way. */
export const RECIPE_FILE = '.udon/environment.yaml';

const MAX_PORT = 65_535;

const toolName = z.string().regex(/^[\w@][\w@:/.-]*$/u, 'This is no name of a tool');
/** YAML reads 3.10 as the number 3.1, so a version with a point needs quotes. */
const version = z.union([z.string().regex(/^[\w.+-]+$/u), z.int()], {
  error: 'This is no version. Write one with a point in quotes, for example "3.10"',
});

/** It is also the name of a log file. */
const programName = z.string().regex(/^[a-z][a-z\d-]*$/u, 'This is no name for a program');
/** Commands that run again when one of their files changes. */
const work = z.strictObject({
  run: z.string().min(1),
  /** Files and patterns. */
  'when-changed': z.array(z.string().min(1)).default([]),
});

/** The jobs of CI that can trust a check of Udon. Each one has its own fresh sandbox. */
const proof = z.strictObject({
  /** The proof stays good when the base branch moves. Usually it does not. */
  'accepts-old-base': z.boolean().default(false),
  /** The name of the job, and the command that it runs. */
  checks: z
    .record(programName, z.string().regex(/^\S(?:.*\S)?$/u, 'This is no command in one line'))
    .refine((checks) => Object.keys(checks).length > 0, { error: 'There is no check' }),
});

const recipe = z
  .strictObject({
    /** Proves that the project works. `udon environment` runs it. */
    check: z.string().min(1).optional(),
    install: work.optional(),
    /** Fills the services with data. It can run a second time on top of its old result. */
    prepare: work.optional(),
    /** What `udon proof` runs. */
    proof: proof.optional(),
    /** Names of variables. The values are never here, because this file is in git. */
    secrets: z
      .array(z.string().regex(/^[A-Z_][A-Z\d_]*$/iu, 'This is no name of a variable'))
      .default([]),
    /** Programs of the project, for example its web server. They start last. */
    servers: z
      .record(
        programName,
        z.strictObject({
          port: z.int().min(1).max(MAX_PORT),
          /** Without it, a server is ready when it takes connections. */
          ready: z.string().min(1).optional(),
          run: z.string().min(1),
        }),
      )
      .default({}),
    /** What the project needs while it runs, for example a database. */
    services: z
      .record(programName, z.strictObject({ ready: z.string().min(1), run: z.string().min(1) }))
      .default({}),
    /** Packages of Debian or Ubuntu. */
    system: z
      .array(z.string().regex(/^[a-z\d][a-z\d+.-]*$/u, 'This is no name of a package'))
      .default([]),
    /** Each tool with its version. The names are those of mise. */
    tools: z.record(toolName, version).default({}),
  })
  .refine(({ servers, services }) => Object.keys(servers).every((name) => !(name in services)), {
    error: 'A server and a service have the same name',
  });

/**
 * What a person does not see. YAML starts a new line at a lonely carriage return, so a command
 * could hide behind a comment.
 */
const HIDDEN = /\r(?!\n)|[^\P{Cc}\r\n\t]|[\p{Cf}\u2028\u2029]/u;

/** How a sandbox gets what the project needs. */
export type Recipe = Readonly<z.infer<typeof recipe>>;

/** The ports that the developer wants to open. A database is no server, so its port is not here. */
export function listServerPorts({ servers }: Recipe): readonly number[] {
  return Object.values(servers).map(({ port }) => port);
}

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
