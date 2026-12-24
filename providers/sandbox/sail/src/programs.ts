import type { ExecProcess, Sailbox } from '@sailresearch/sdk';
import { createCommandRunner } from '@udon/command-runner';
import type { Listener, Program } from '@udon/command-runner';
import type { CommandRunner } from '@udon/provider-api';

/** In the memory of the machine, so it is empty after a new start. */
const STATE = '/run/udon';
const ENDED = 'udon-exit:';

export function createSailRunner(box: Sailbox): CommandRunner {
  return createCommandRunner({
    ask: async (script, args) => {
      const { exitCode, stderr, stdout } = await box.run(shell(script, args));
      if (exitCode !== 0) {
        throw explain(stderr);
      }
      return stdout;
    },
    explain,
    start: async (script, args, listener) =>
      follow(await box.exec(shell(script, args), { openStdin: true }), listener),
    state: STATE,
  });
}

function shell(script: string, args: readonly string[]): readonly string[] {
  return ['sh', '-c', script, 'udon', ...args];
}

function explain(errors: string): Error {
  return new Error(`Sail could not do it: ${errors.trim() || 'the connection ended'}`);
}

function follow(process: ExecProcess, { onErrors, onOutput }: Listener): Program {
  const forward = async (): Promise<void> => {
    for await (const chunk of process.stdout.raw()) {
      onOutput(chunk);
    }
  };
  let said = '';
  const listen = async (): Promise<void> => {
    for await (const chunk of process.stderr.raw()) {
      said += chunk.toString();
      onErrors(chunk);
    }
  };
  const finish = async (): Promise<void> => {
    await Promise.all([listen(), forward()]);
    if (!said.includes(ENDED)) {
      // The connection was lost. Sail still knows how the command ended.
      const { stderr } = await process.wait();
      onErrors(Buffer.from(`\n${stderr}`));
    }
  };
  return {
    drop: () => {
      void letGo(process);
    },
    ended: finish(),
    send: async (text) => {
      try {
        await process.writeStdin(text);
        await process.closeStdin();
      } catch (error) {
        // A stop can end the program first. Its end tells what happened.
        if (!(error instanceof Error && 'code' in error && error.code === 'BrokenPipe')) {
          throw error;
        }
      }
    },
  };
}

/** The end of its input ends a program that waits, also when the program that holds it is gone. */
async function letGo(process: ExecProcess): Promise<void> {
  await Promise.allSettled([process.closeStdin()]);
  await Promise.allSettled([process.cancel({ force: true })]);
}
