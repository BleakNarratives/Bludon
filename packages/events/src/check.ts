import { z } from 'zod';

/** What the check of the project said in a new sandbox, where only the recipe ran. */
export const check = z.strictObject({
  /** The agent heard of a failure. */
  agentKnows: z.boolean(),
  command: z.string(),
  /** In milliseconds. Null until the end. */
  endedAt: z.number().nullable(),
  /** Null when the command did not end, or did not start. */
  exitCode: z.number().nullable(),
  /** How many files it looked at. */
  files: z.number(),
  id: z.string(),
  /** The files of the session are not the ones that it looked at any more. */
  isOld: z.boolean(),
  /** What the commands printed. The middle of a long text is left out. */
  output: z.string(),
  /** The sandbox provider. */
  place: z.string(),
  seconds: z.number(),
  /** So many tests did not run, as far as the output says it. A pass says nothing about them. */
  skipped: z.number(),
  state: z.enum(['failed', 'passed', 'runs', 'stopped']),
  /** What runs now, or what failed before the command could start. Empty for the command itself. */
  step: z.string(),
  /** Names the files that it looked at. Other files have another name. */
  version: z.string(),
});

export type Check = Readonly<z.infer<typeof check>>;

/** Reads a check that somebody kept as text. Gives nothing when it is not one. */
export function readCheck(text: string): Check | undefined {
  try {
    return check.safeParse(JSON.parse(text)).data;
  } catch {
    return undefined;
  }
}
