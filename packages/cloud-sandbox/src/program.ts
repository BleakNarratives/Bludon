import type { Listener } from '@udon/command-runner';

import type { Channel, CloudMachine } from './machine.ts';

/** The end of a program can arrive a moment after its input broke. */
const END_LIMIT_MS = 2000;
const ENDED = 'ended';

/** A company, by its name for people, and one of its machines. */
export interface Place {
  readonly machine: CloudMachine;
  readonly title: string;
}

/** Runs a short script and gives its output. */
export async function ask(
  { machine, title }: Place,
  script: string,
  args: readonly string[],
): Promise<string> {
  const output: Uint8Array[] = [];
  const errors: Uint8Array[] = [];
  const channel = await start(machine, shell(script, args), {
    onErrors: (chunk) => {
      errors.push(chunk);
    },
    onOutput: (chunk) => {
      output.push(chunk);
    },
  });
  await channel.end();
  if ((await channel.ended) !== 0) {
    throw explain(title, Buffer.concat(errors).toString());
  }
  return Buffer.concat(output).toString();
}

/** Starts a program whose input is no error when the program is gone already. */
export async function start(
  machine: CloudMachine,
  command: readonly string[],
  listener: Listener,
): Promise<Channel> {
  const { end, ended, kill, write } = await machine.start(command, listener);
  const unlessGone = async (send: () => Promise<void>): Promise<void> => {
    try {
      await send();
    } catch (error) {
      const gone = async (): Promise<typeof ENDED> => {
        await ended;
        return ENDED;
      };
      if ((await Promise.race([gone(), Bun.sleep(END_LIMIT_MS)])) !== ENDED) {
        throw error;
      }
    }
  };
  return {
    end: async () => unlessGone(end),
    ended,
    kill,
    write: async (data) => unlessGone(async () => write(data)),
  };
}

export function shell(script: string, args: readonly string[]): readonly string[] {
  return ['sh', '-c', script, 'udon', ...args];
}

export function explain(title: string, errors: string): Error {
  return new Error(`${title} could not do it: ${errors.trim() || 'the connection ended'}`);
}
