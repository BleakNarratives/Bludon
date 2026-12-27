import { z } from 'zod';

export const decision = z.strictObject({
  /** The main agent has heard of the way that the developer chose. */
  agentKnows: z.boolean(),
  /** The place in `ways` of the way that the work goes now. */
  at: z.number(),
  /**
   * `unsaid` is a choice that the agent did not name. `read` stands in a file, `said` in a message
   * of the developer, and `tried` has a result.
   */
  basis: z.enum(['guess', 'read', 'said', 'tried', 'unsaid']),
  files: z.array(z.string()),
  id: z.string(),
  /** Lines of the change, for example `+12 text`. A long change is cut. */
  lines: z.array(z.string()),
  /** Only for a memory. `texts` has the file for each way, and an empty text is no file. */
  memory: z
    .strictObject({
      name: z.string(),
      scope: z.enum(['company', 'personal', 'project']),
      texts: z.array(z.string()),
    })
    .optional(),
  /** What happens now, or what the developer must know after a change. Empty when there is nothing. */
  news: z.string(),
  /** What the decision stands on: a command, a line of a file, or a line of the change. Empty for a guess. */
  proof: z.string(),
  reason: z.string(),
  /** `yours` is a way that the developer chose, and the agent has built it. */
  state: z.enum(['changes', 'kept', 'open', 'yours']),
  title: z.string(),
  /** The way that the agent went is the first one. */
  ways: z.array(z.string()),
});

/** A choice that the agent made without the developer, when another way was possible. */
export type Decision = Readonly<z.infer<typeof decision>>;

/** Reads the decisions that somebody kept as text. Gives none when it is something else. */
export function readDecisions(text: string): readonly Decision[] {
  try {
    return z.array(decision).safeParse(JSON.parse(text)).data ?? [];
  } catch {
    return [];
  }
}
