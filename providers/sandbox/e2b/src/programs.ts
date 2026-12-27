import type { Channel, Listener } from '@udon/cloud-sandbox';
import type { CommandHandle, Sandbox } from 'e2b';

import type { Account } from './account.ts';

/** E2B makes text of the output, so bytes that are no text do not arrive as they were. */
export async function startProgram(
  { commands }: Sandbox,
  { errors }: Account,
  { command, listener }: { readonly command: readonly string[]; readonly listener: Listener },
): Promise<Channel> {
  const program = await commands.run(`exec ${command.map((part) => quote(part)).join(' ')}`, {
    background: true,
    onStderr: (text) => {
      listener.onErrors(Buffer.from(text));
    },
    onStdout: (text) => {
      listener.onOutput(Buffer.from(text));
    },
    retainOutput: false,
    shell: ['/bin/sh', '-c'],
    stdin: true,
    // Without this, E2B ends each command after a minute.
    timeoutMs: 0,
    user: 'root',
  });
  return {
    end: async () => program.closeStdin(),
    ended: readCode(program, errors),
    kill: async () => {
      await program.kill();
    },
    write: async (data) => program.sendStdin(data),
  };
}

async function readCode(
  program: CommandHandle<undefined>,
  { exit }: Account['errors'],
): Promise<number> {
  try {
    const { exitCode } = await program.wait();
    return exitCode;
  } catch (error) {
    if (error instanceof exit) {
      return error.exitCode;
    }
    throw error;
  }
}

function quote(text: string): string {
  return `'${text.replaceAll("'", String.raw`'\''`)}'`;
}
