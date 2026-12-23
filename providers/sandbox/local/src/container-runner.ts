import type { CommandRequest, CommandRunner } from '@udon/provider-api';

import { FIND, READY, RUN, STOP, writeCommand } from './container-scripts.ts';
import { ask, explain } from './engines.ts';
import type { Engine } from './engines.ts';
import { openGate } from './gate.ts';
import { createStopper } from './stopper.ts';

/** After a stop, the program of the engine normally ends at once. */
const END_LIMIT_MS = 5000;
/** A line of its own, because an engine can write a message of its own after it. */
const EXIT = /^udon-exit:(?<code>\d+)$/mu;

interface Place {
  readonly engine: Engine;
  readonly container: string;
  /** The folder in the container for what Udon knows about its commands. */
  readonly state: string;
}

/** The program of the engine, while it is connected to one command. */
interface Client {
  readonly engine: Engine;
  readonly child: Bun.Subprocess<'pipe', 'pipe', 'pipe'>;
  readonly ready: Promise<true>;
  /** What the script says, for example the exit code. */
  readonly ended: Promise<string>;
}

/**
 * Runs commands in a container. The handle is a mark in the variables of the command, and its
 * children get it too. Udon finds and stops them inside the container, because an engine leaves
 * a command alone when the program that asked for it ends.
 */
export function createContainerRunner(place: Place): CommandRunner {
  return {
    findRunning: async (handles) => {
      if (handles.length === 0) {
        return [];
      }
      const output = await runScript(place, FIND, handles);
      const running = new Set(output.split('\n'));
      return handles.filter((handle) => running.has(handle));
    },
    run: async (request) => run(place, request),
    stop: async (handle) => {
      const output = await runScript(place, STOP, [handle]);
      return output.trim() === 'stopped';
    },
  };
}

async function run(place: Place, request: CommandRequest): Promise<number> {
  if (request.signal?.aborted === true) {
    throw new Error('aborted');
  }
  using stopper = createStopper(request);
  const handle = Bun.randomUUIDv7();
  const client = waitAtGate(place, handle, request.onOutput);
  try {
    await passGate(client, request, { handle, stopped: stopper.stopped });
  } catch (error) {
    // Its input ends without a command, so nothing starts.
    client.child.kill('SIGKILL');
    throw error;
  }
  const last = await Promise.race([client.ended, stopper.stopped]);
  if (last instanceof Error) {
    await runScript(place, STOP, [handle]);
    await Promise.race([client.ended, Bun.sleep(END_LIMIT_MS)]);
    client.child.kill('SIGKILL');
    throw last;
  }
  const code = EXIT.exec(last)?.groups?.['code'];
  if (code === undefined) {
    throw await explain(place.engine, last);
  }
  return Number(code);
}

/** Starts what waits for the command in the container. A stop can already find it. */
function waitAtGate(
  { container, engine, state }: Place,
  handle: string,
  onOutput: (chunk: Buffer) => void,
): Client {
  const script = ['sh', '-c', RUN, 'udon', `${state}/${handle}`, handle];
  const child = Bun.spawn([engine.program, 'exec', '--interactive', container, ...script], {
    stderr: 'pipe',
    stdin: 'pipe',
    stdout: 'pipe',
    windowsHide: true,
  });
  const ready = Promise.withResolvers<true>();
  const ended = finish(child, onOutput, () => {
    ready.resolve(true);
  });
  return { child, ended, engine, ready: ready.promise };
}

/** Saves the handle first, and then sends the command. */
async function passGate(
  { child, ended, engine, ready }: Client,
  request: CommandRequest,
  { handle, stopped }: { readonly handle: string; readonly stopped: Promise<Error> },
): Promise<void> {
  const first = await Promise.race([ready, ended, stopped]);
  if (first instanceof Error) {
    throw first;
  }
  if (first !== true) {
    throw await explain(engine, first);
  }
  await request.onReady(handle);
  await openGate(child.stdin, writeCommand(request, handle));
}

/** Hands over the output, and gives what the script itself says. */
async function finish(
  child: Client['child'],
  onOutput: (chunk: Buffer) => void,
  onReady: () => void,
): Promise<string> {
  const forward = async (): Promise<void> => {
    for await (const chunk of child.stdout) {
      onOutput(Buffer.from(chunk));
    }
  };
  const listen = async (): Promise<string> => {
    const decoder = new TextDecoder();
    let said = '';
    for await (const chunk of child.stderr) {
      said += decoder.decode(chunk, { stream: true });
      if (said.includes(READY)) {
        onReady();
      }
    }
    return said;
  };
  const [said] = await Promise.all([listen(), forward(), child.exited]);
  return said;
}

async function runScript(
  { container, engine }: Place,
  script: string,
  args: readonly string[],
): Promise<string> {
  const { errors, exitCode, output } = await ask(engine, [
    'exec',
    container,
    'sh',
    '-c',
    script,
    'udon',
    ...args,
  ]);
  if (exitCode !== 0) {
    throw await explain(engine, errors);
  }
  return new TextDecoder().decode(output);
}
