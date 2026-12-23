import { open, rm } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { CommandRequest, CommandRunner } from '@udon/provider-api';

import { findRunning, groupMembers, identify, parseIdentity, signalGroup } from './processes.ts';

/** The shell waits for one line, so the caller can save the handle before the command starts. */
const GATE = 'IFS= read -r go || exit 125; exec "$1" -c "$2" </dev/null';
const OUTPUT_POLL_MS = 50;
const CHUNK_BYTES = 65_536;
const PRIVATE_FILE = 0o600;
const MS_PER_SECOND = 1000;
const STOP_POLL_MS = 50;
const STOP_POLLS = 40;

/** Runs commands in any folder of this computer, with the rights of the developer. */
export const localRunner: CommandRunner = { findRunning: findHandles, run, stop };

async function run(request: CommandRequest): Promise<number> {
  if (request.signal?.aborted === true) {
    throw new Error('aborted');
  }
  await using output = await openOutput();
  const child = spawnBehindGate(request, output.fd);
  try {
    await request.onReady(JSON.stringify(await identify(child.pid)));
  } catch (error) {
    signalGroup(child.pid, 'SIGKILL');
    throw error;
  }

  using stopper = createStopper(request);
  await child.stdin.write('go\n');
  await child.stdin.end();

  const result = await follow(output, waitForEnd(child, stopper.stopped), request.onOutput);
  if (result instanceof Error) {
    throw result;
  }
  return result;
}

async function waitForEnd(
  child: Pick<Bun.Subprocess, 'exited' | 'pid'>,
  stopped: Promise<Error>,
): Promise<Error | number> {
  const result = await Promise.race([child.exited, stopped]);
  if (result instanceof Error) {
    await stopGroup(child.pid);
  }
  return result;
}

/** Hands over the output while the command runs, then what is left at its end. */
async function follow<T>(
  file: FileHandle,
  ended: Promise<T>,
  onOutput: (chunk: Buffer) => void,
): Promise<T> {
  let position = 0;
  for (;;) {
    const done = await Promise.race([isOver(ended), Bun.sleep(OUTPUT_POLL_MS)]);
    position = await forward(file, position, onOutput);
    if (done === true) {
      return ended;
    }
  }
}

/**
 * The output goes to a file without a name, not to a pipe.
 * A server that the command leaves in the background can then write for ever, and nothing waits for it.
 */
async function openOutput(): Promise<FileHandle> {
  const name = path.join(tmpdir(), `udon-${Bun.randomUUIDv7()}`);
  const file = await open(name, 'wx+', PRIVATE_FILE);
  await rm(name);
  return file;
}

function spawnBehindGate(
  request: CommandRequest,
  output: number,
): Bun.Subprocess<'pipe', number, number> {
  const shell = Bun.which('bash') ?? '/bin/sh';
  return Bun.spawn(['/bin/sh', '-c', GATE, 'udon', shell, request.command], {
    cwd: request.cwd,
    // The command gets its own process group. One signal then reaches all its children.
    detached: true,
    env: request.env,
    stderr: output,
    stdin: 'pipe',
    stdout: output,
    windowsHide: true,
  });
}

/** Gives the reason when the command must stop before its end. */
function createStopper({
  signal,
  timeoutSeconds,
}: CommandRequest): Disposable & { readonly stopped: Promise<Error> } {
  const { promise, resolve } = Promise.withResolvers<Error>();
  const onAbort = (): void => {
    resolve(new Error('aborted'));
  };
  signal?.addEventListener('abort', onAbort, { once: true });
  if (signal?.aborted === true) {
    onAbort();
  }
  const timer =
    timeoutSeconds === undefined
      ? undefined
      : setTimeout(() => {
          resolve(new Error(`timeout:${timeoutSeconds}`));
        }, timeoutSeconds * MS_PER_SECOND);
  return {
    [Symbol.dispose]: () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    },
    stopped: promise,
  };
}

async function isOver(ended: Promise<unknown>): Promise<true> {
  await ended;
  return true;
}

/** Gives what is new in the file, up to its size now. Gives the position for the next time. */
async function forward(
  file: FileHandle,
  position: number,
  onOutput: (chunk: Buffer) => void,
): Promise<number> {
  const { size } = await file.stat();
  let next = position;
  while (next < size) {
    const buffer = Buffer.alloc(Math.min(size - next, CHUNK_BYTES));
    const { bytesRead } = await file.read(buffer, 0, buffer.length, next);
    if (bytesRead === 0) {
      break;
    }
    onOutput(buffer.subarray(0, bytesRead));
    next += bytesRead;
  }
  return next;
}

async function findHandles(handles: readonly string[]): Promise<readonly string[]> {
  const identities = handles.map((handle) => ({ ...parseIdentity(handle), handle }));
  const running = await findRunning(identities);
  return running.map(({ handle }) => handle);
}

async function stop(handle: string): Promise<boolean> {
  const [identity] = await findRunning([parseIdentity(handle)]);
  return identity === undefined ? false : stopGroup(identity.pid);
}

/** Asks the group to end, then forces it. Gives false when the group was already empty. */
export async function stopGroup(group: number): Promise<boolean> {
  if (!signalGroup(group, 'SIGTERM')) {
    return false;
  }
  for (let poll = 0; poll < STOP_POLLS; poll += 1) {
    const members = await groupMembers(group);
    if (members.length === 0) {
      return true;
    }
    await Bun.sleep(STOP_POLL_MS);
  }
  signalGroup(group, 'SIGKILL');
  return true;
}
