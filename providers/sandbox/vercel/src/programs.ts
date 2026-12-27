import { numberProgram } from '@udon/cloud-sandbox';
import type { Channel, Listener } from '@udon/cloud-sandbox';
import type { Command, Sandbox } from '@vercel/sandbox';

/**
 * Runs a program as root. Vercel makes text of the output, so bytes that are no text do not arrive
 * as they were. A signal of Vercel may reach only `sudo`, so another program stops this one.
 */
export async function startProgram(
  box: Sandbox,
  wanted: readonly string[],
  listener: Listener,
): Promise<Channel> {
  const { command, kill } = numberProgram(wanted);
  const [cmd = '', ...args] = command;
  const program = await box.runCommand({ args, cmd, detached: true, stdin: true, sudo: true });
  return {
    end: async () => program.closeStdin(),
    ended: follow(program, listener),
    kill: async () => {
      const [killer = '', ...rest] = kill;
      await box.runCommand({ args: rest, cmd: killer, sudo: true });
    },
    write: async (data) => program.writeStdin(data),
  };
}

async function follow(program: Command, { onErrors, onOutput }: Listener): Promise<number> {
  for await (const { data, stream } of program.logs()) {
    const tell = stream === 'stdout' ? onOutput : onErrors;
    tell(Buffer.from(data));
  }
  const { exitCode } = await program.wait();
  return exitCode;
}
