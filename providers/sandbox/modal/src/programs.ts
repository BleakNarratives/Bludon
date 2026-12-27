import type { Channel, Listener } from '@udon/cloud-sandbox';
import type { Sandbox } from 'modal';

/** Modal cannot stop one program, so each says its number, and another program stops it. */
const START = 'echo $$ > "$0" && exec "$@"';
const KILL = 'kill -9 "$(cat "$0")"; rm -f "$0"';

export async function startProgram(
  box: Sandbox,
  command: readonly string[],
  { onErrors, onOutput }: Listener,
): Promise<Channel> {
  const number = `/run/udon-${Bun.randomUUIDv7()}`;
  const program = await box.exec(['sh', '-c', START, number, ...command], { mode: 'binary' });
  const input = program.stdin.getWriter();
  const follow = async (): Promise<number> => {
    await Promise.all([read(program.stdout, onOutput), read(program.stderr, onErrors)]);
    return program.wait();
  };
  return {
    end: async () => input.close(),
    ended: follow(),
    kill: async () => {
      const killer = await box.exec(['sh', '-c', KILL, number]);
      await killer.wait();
    },
    write: async (data) => input.write(Buffer.from(data)),
  };
}

async function read(
  stream: ReadableStream<Uint8Array>,
  onChunk: (chunk: Buffer) => void,
): Promise<void> {
  for await (const chunk of stream) {
    onChunk(Buffer.from(chunk));
  }
}
