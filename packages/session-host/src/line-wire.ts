import type { RpcTransport } from 'capnweb';

export class LostError extends Error {
  public override readonly name = 'LostError';

  public constructor() {
    super('The connection to the server is lost. Look if this happened before you try again.');
  }
}

export interface LineWireOptions {
  readonly lines: AsyncIterator<string, undefined>;
  readonly write: (text: string) => void;
  readonly close: () => void;
}

export interface LineWire extends RpcTransport {
  /** Settles when the connection has gone. */
  readonly lost: Promise<boolean>;
  readonly isLost: () => boolean;
  /** When the other side said something the last time. */
  readonly heardAt: () => number;
}

/** Carries the calls over the input and the output of a program. A line is a message. */
export function createLineWire({ close, lines, write }: LineWireOptions): LineWire {
  const { promise, resolve } = Promise.withResolvers<boolean>();
  let isLost = false;
  let heardAt = performance.now();
  const lose = (): void => {
    isLost = true;
    close();
    resolve(true);
  };
  return {
    abort: lose,
    heardAt: () => heardAt,
    isLost: () => isLost,
    lost: promise,
    receive: async () => {
      const next = await readNext(lines);
      if (next === undefined || isLost) {
        // Who waits for an answer sees the reason in `isLost`.
        lose();
        throw new LostError();
      }
      heardAt = performance.now();
      return next;
    },
    send: (message) => {
      if (!isLost) {
        write(`${message}\n`);
      }
    },
  };
}

async function readNext(lines: AsyncIterator<string, undefined>): Promise<string | undefined> {
  try {
    const { value } = await lines.next();
    return value;
  } catch {
    // A line that is too long, or a pipe that broke.
    return undefined;
  }
}

/** Reads line by line. A line longer than `max` ends it, so that nobody can fill the memory. */
export async function* readLines(
  input: AsyncIterable<Uint8Array>,
  max: number,
): AsyncGenerator<string, undefined> {
  const decoder = new TextDecoder();
  let rest: string[] = [];
  let length = 0;
  for await (const chunk of input) {
    const [end = '', ...lines] = decoder.decode(chunk, { stream: true }).split('\n');
    rest.push(end);
    length += end.length;
    if (length > max || lines.some((line) => line.length > max)) {
      throw new Error('This line is too long.');
    }
    const last = lines.pop();
    if (last !== undefined) {
      yield rest.join('');
      yield* lines;
      rest = [last];
      ({ length } = last);
    }
  }
  return undefined;
}
