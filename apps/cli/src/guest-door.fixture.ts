import type { Desk } from './desk.fixture.ts';

const UDON = Bun.fileURLToPath(new URL('main.ts', import.meta.url));

/** The end of a connection from another computer, without the screen. It writes the lines itself. */
export interface RawDoor extends AsyncDisposable {
  readonly hello: string;
  /** Calls something on the server, and gives the line with the answer. */
  readonly call: (name: string, ...args: readonly unknown[]) => Promise<string>;
  /** Settles when the server has closed the connection. */
  readonly ended: Promise<number>;
}

/** Starts what SSH starts on a server for the key of a guest. */
export async function openRawDoor(desk: Desk, guestId: string): Promise<RawDoor> {
  const door = Bun.spawn([process.execPath, UDON, 'door', guestId], {
    env: { HOME: desk.home, PATH: Bun.env['PATH'], UDON_HOME: desk.home },
    stderr: 'inherit',
    stdin: 'pipe',
    stdout: 'pipe',
    windowsHide: true,
  });
  const lines = readLines(door.stdout);
  const { value: hello = '' } = await lines.next();
  let calls = 0;
  return {
    call: async (name, ...args) => {
      calls += 1;
      void door.stdin.write(`${JSON.stringify(['push', ['pipeline', 0, [name], args]])}\n`);
      void door.stdin.write(`${JSON.stringify(['pull', calls])}\n`);
      await door.stdin.flush();
      const { value = 'the connection is closed' } = await lines.next();
      return value;
    },
    ended: door.exited,
    hello,
    [Symbol.asyncDispose]: async () => {
      door.kill();
      await door.exited;
    },
  };
}

async function* readLines(output: ReadableStream<Uint8Array>): AsyncGenerator<string, undefined> {
  const decoder = new TextDecoder();
  let rest = '';
  for await (const part of output) {
    const lines = (rest + decoder.decode(part, { stream: true })).split('\n');
    rest = lines.pop() ?? '';
    yield* lines;
  }
  return undefined;
}
