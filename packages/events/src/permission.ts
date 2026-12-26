/**
 * What an agent may do without the developer, where no sandbox holds its commands.
 *
 * `free`: all of it. `auto`: a small model reads each command first and stops what is dangerous.
 * `manual`: the developer says yes to each command and each change of a file.
 */
export const MODES = ['free', 'auto', 'manual'] as const;
export type Mode = (typeof MODES)[number];

/** A step that waits for a yes. */
export interface CallQuestion {
  readonly tool: 'bash' | 'edit' | 'write';
  /** The command, or the file. */
  readonly target: string;
  /** What changes in the file, as lines of a difference. Empty for a command. */
  readonly lines: readonly string[];
}
