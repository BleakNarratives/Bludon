import type { CommandRunner } from '@udon/provider-api';

/** A shorter value is often a normal word. Without it, the agent could not read a path any more. */
const MIN_CHARS = 10;
/** A key has several lines, and a tool can show one of them, or a number before each. */
const MIN_LINE_CHARS = 20;
/** Keeps each byte as it is, so a chunk can end inside of a character. */
const BYTES = 'latin1';

/**
 * Shows the name of a secret in place of its value. This prevents accidents only: a command can
 * still print a value in another form.
 */
export interface Hider {
  readonly add: (secrets: Readonly<Record<string, string>>) => void;
  readonly hide: (text: string) => string;
  /** Hides the values in all that a command prints. */
  readonly wrap: (runner: CommandRunner) => CommandRunner;
}

interface Filter {
  readonly add: (chunk: Buffer) => void;
  /** Gives what it kept, because the output has no more. */
  readonly end: () => void;
}

export function createHider(): Hider {
  /** Each value with its name. A value stays here after the recipe lost it, because it can be in a file. */
  const known = new Map<string, string>();
  const hide = (text: string, encode: (value: string) => string = String): string => {
    let hidden = text;
    // A long value can hold a short one.
    for (const [value, name] of [...known].toSorted(
      ([one], [other]) => other.length - one.length,
    )) {
      hidden = hidden.replaceAll(encode(value), () => `[${name}]`);
    }
    return hidden;
  };
  const openFilter = (onOutput: (chunk: Buffer) => void): Filter => {
    let rest = '';
    const give = (text: string): void => {
      if (text !== '') {
        onOutput(Buffer.from(text, BYTES));
      }
    };
    return {
      add: (chunk) => {
        const text = hide(rest + chunk.toString(BYTES), toBytes);
        const start = findStart(
          text,
          [...known.keys()].map((value) => toBytes(value)),
        );
        rest = text.slice(start);
        give(text.slice(0, start));
      },
      end: () => {
        give(rest);
      },
    };
  };
  return {
    add: (secrets) => {
      for (const [name, value] of Object.entries(secrets)) {
        if (value.length >= MIN_CHARS) {
          known.set(value, name);
        }
      }
    },
    hide: (text) => hideLines(hide(text), known),
    wrap: (runner) => ({
      findRunning: runner.findRunning,
      run: async (request) => {
        const filter = openFilter(request.onOutput);
        try {
          return await runner.run({ ...request, onOutput: filter.add });
        } finally {
          filter.end();
        }
      },
      stop: runner.stop,
    }),
  };
}

/** Only for a whole text. A chunk can end inside of a value, and then its lines would go first. */
function hideLines(text: string, known: ReadonlyMap<string, string>): string {
  let hidden = text;
  for (const [value, name] of known) {
    const lines = value.includes('\n') ? value.split('\n').map((line) => line.trim()) : [];
    for (const line of lines.filter(({ length }) => length >= MIN_LINE_CHARS)) {
      hidden = hidden.replaceAll(line, () => `[${name}]`);
    }
  }
  return hidden;
}

function toBytes(value: string): string {
  return Buffer.from(value).toString(BYTES);
}

/** Finds where a value starts that the next chunk can complete. */
function findStart(text: string, values: readonly string[]): number {
  let start = text.length;
  for (const value of values) {
    for (let length = Math.min(value.length - 1, text.length); length > 0; length -= 1) {
      if (text.endsWith(value.slice(0, length))) {
        start = Math.min(start, text.length - length);
        break;
      }
    }
  }
  return start;
}
