import type { Step } from './steps.ts';

/** Outside of the project. A new sandbox does not have it, so it runs all steps. */
const STATE = '"$HOME/.local/state/udon/steps"';

/** Prints the name and the key of each step that ended well. */
export const LIST_DONE = `cd ${STATE} 2> /dev/null || exit 0; for name in *.key; do [ -e "$name" ] && echo "\${name%.key} $(cat "$name")"; done; true`;

export function readDone(output: string): Map<string, string> {
  return new Map(
    output
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => {
        const [name = '', key = ''] = line.split(' ');
        return [name, key];
      }),
  );
}

/**
 * A step that ended well leaves its key. What it starts in the background must not hold the lock.
 * Bash ignores `set -e` in a group before `||`, so the exit code has a line of its own.
 */
export function writeStep({ key, name, program, script }: Step): string {
  if (program !== undefined) {
    return `
      mkdir -p ${STATE} && exec 9> ${STATE}/lock && flock 9 || exit 1
      (
${script}
      ) 9>&-
    `;
  }
  return `
    state=${STATE}
    mkdir -p "$state" && exec 9> "$state/lock" && flock 9 || exit 1
    [ "$(cat "$state/${name}.key" 2> /dev/null)" != ${key} ] || exit 0
    rm -f "$state/${name}.key"
    (
${script}
    ) 9>&-
    code=$?
    [ "$code" = 0 ] || exit "$code"
    echo ${key} > "$state/${name}.key"
  `;
}
