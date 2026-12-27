import type { ProcessHandle, Sandbox } from '@daytona/sdk/v2';
import type { Channel, Listener } from '@udon/cloud-sandbox';

import type { Account } from './account.ts';

/** A machine that sleeps wakes for a call. When that takes long, the same call must come again. */
const WAKE_LIMIT_MS = 180_000;
const WAIT_MS = 1000;
/** Daytona keeps the output, so a connection that breaks goes on where it was. */
const CUT_LIMIT = 5;
/** For a program that a signal ended, because it has no code of its own. */
const NO_CODE = -1;

export async function startProgram(
  { process }: Sandbox,
  account: Account,
  { command, listener }: { readonly command: readonly string[]; readonly listener: Listener },
): Promise<Channel> {
  const program = await whenAwake(account, async () =>
    process.start({ argv: command }, { stdin: 'open', user: 'root' }),
  );
  return {
    end: async () => program.closeStdin(),
    ended: follow(program, account, listener),
    kill: async () => program.kill({ signal: 'KILL' }),
    write: async (data) => program.writeStdin(data),
  };
}

/** Gives the output while the program runs, and then its exit code. */
async function follow(
  program: ProcessHandle,
  { errors }: Account,
  { onErrors, onOutput }: Listener,
): Promise<number> {
  let code = NO_CODE;
  let cursor: string | undefined;
  let cuts = 0;
  const read = async (): Promise<number> => {
    try {
      for await (const event of program.streamLogs({
        encoding: 'base64',
        ...(cursor !== undefined && { cursor }),
      })) {
        ({ cursor } = event);
        cuts = 0;
        if (event.type === 'log') {
          const send = event.frame.channel === 'stderr' ? onErrors : onOutput;
          send(Buffer.from(event.frame.data, 'base64'));
        } else if (event.type === 'state') {
          code = event.result.exitCode ?? NO_CODE;
        }
      }
      return code;
    } catch (error) {
      cuts += 1;
      if (!(error instanceof errors.cut) || cuts > CUT_LIMIT) {
        throw error;
      }
      await Bun.sleep(WAIT_MS);
      return read();
    }
  };
  return read();
}

export async function whenAwake<Result>(
  { errors }: Account,
  call: () => Promise<Result>,
): Promise<Result> {
  const end = Date.now() + WAKE_LIMIT_MS;
  const next = async (): Promise<Result> => {
    try {
      return await call();
    } catch (error) {
      if (!(error instanceof errors.waking) || Date.now() > end) {
        throw error;
      }
      await Bun.sleep(WAIT_MS);
      return next();
    }
  };
  return next();
}
