/**
 * What an agent may do without the developer, where no sandbox holds its commands.
 *
 * `free`: all of it. `auto`: a small model reads each command first and stops what is dangerous.
 * `manual`: the developer says yes to each command, each change of a file, and each step in a
 * browser or another program that does more than look.
 */
export const MODES = ['free', 'auto', 'manual'] as const;
export type Mode = (typeof MODES)[number];

/** A step that waits for a yes. */
export interface CallQuestion {
  readonly tool: 'bash' | 'browser' | 'computer' | 'edit' | 'service' | 'write';
  /** The command, the file, or the steps in a browser or another program. */
  readonly target: string;
  /** What changes in the file, as lines of a difference. Empty for a command. */
  readonly lines: readonly string[];
}
