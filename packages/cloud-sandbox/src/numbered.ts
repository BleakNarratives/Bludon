/** Writes its number to a file, and becomes the program. */
const START = 'echo $$ > "$0" && exec "$@"';
const KILL = 'kill -9 "$(cat "$0")"; rm -f "$0"';

export interface NumberedProgram {
  readonly command: readonly string[];
  /** Another program, which forces the first one to end. */
  readonly kill: readonly string[];
}

/** For a company that cannot stop one program for sure: the program says its number itself. */
export function numberProgram(command: readonly string[]): NumberedProgram {
  const file = `/run/udon-${Bun.randomUUIDv7()}`;
  return {
    command: ['sh', '-c', START, file, ...command],
    kill: ['sh', '-c', KILL, file],
  };
}
