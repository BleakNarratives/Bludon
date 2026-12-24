import type { CommandRequest, CommandRunner } from '@udon/provider-api';

import { FIND, READY, RUN, STOP, writeCommand } from './scripts.ts';
import { createStopper } from './stopper.ts';

/** After a stop, the program normally ends at once. */
const END_LIMIT_MS = 5000;
/** A line of its own, because an engine can write a message of its own after it. */
const EXIT = /^udon-exit:(?<code>\d+)$/mu;

export interface Listener {
  readonly onOutput: (chunk: Buffer) => void;
  readonly onErrors: (chunk: Uint8Array) => void;
}

/** A shell script that runs in a sandbox and waits for its input. */
export interface Program {
  /** Sends the only input, and ends it. A program that is gone already is no error. */
  readonly send: (text: string) => Promise<void>;
  /** Everything that the program said has arrived. */
  readonly ended: Promise<void>;
  /** Lets go of the program. Its input ends, so a command that did not start never starts. */
  readonly drop: () => void;
}

/** How to reach the shell of a Linux machine. It needs `setsid`, `grep` and `/proc`. */
export interface LinuxMachine {
  /** The folder there for what Udon knows about its commands. */
  readonly state: string;
  readonly start: (
    script: string,
    args: readonly string[],
    listener: Listener,
  ) => Program | Promise<Program>;
  /** Runs a short script and gives its output. It throws when the script fails. */
  readonly ask: (script: string, args: readonly string[]) => Promise<string>;
  /** Says for a person why a program ended too early. */
  readonly explain: (errors: string) => Error | Promise<Error>;
}

interface Client extends Pick<Program, 'drop' | 'send'> {
  readonly ready: Promise<true>;
  /** What the script says, for example the exit code. */
  readonly ended: Promise<string>;
}

/**
 * Runs commands in a sandbox. The handle is a mark in the variables of the command, and its
 * children get it too. Udon finds and stops them inside the sandbox, because a command there goes
 * on when the program that asked for it ends.
 */
export function createCommandRunner(machine: LinuxMachine): CommandRunner {
  return {
    findRunning: async (handles) => {
      if (handles.length === 0) {
        return [];
      }
      const output = await machine.ask(FIND, handles);
      const running = new Set(output.split('\n'));
      return handles.filter((handle) => running.has(handle));
    },
    run: async (request) => run(machine, request),
    stop: async (handle) => {
      const output = await machine.ask(STOP, [handle]);
      return output.trim() === 'stopped';
    },
  };
}

async function run(machine: LinuxMachine, request: CommandRequest): Promise<number> {
  if (request.signal?.aborted === true) {
    throw new Error('aborted');
  }
  using stopper = createStopper(request);
  const handle = Bun.randomUUIDv7();
  const client = await waitAtGate(machine, handle, request.onOutput);
  try {
    await passGate(machine, client, { handle, request, stopped: stopper.stopped });
  } catch (error) {
    client.drop();
    throw error;
  }
  const last = await Promise.race([client.ended, stopper.stopped]);
  if (last instanceof Error) {
    await machine.ask(STOP, [handle]);
    await Promise.race([client.ended, Bun.sleep(END_LIMIT_MS)]);
    client.drop();
    throw last;
  }
  const code = EXIT.exec(last)?.groups?.['code'];
  if (code === undefined) {
    throw await machine.explain(last);
  }
  return Number(code);
}

/** Starts what waits for the command in the sandbox. A stop can already find it. */
async function waitAtGate(
  machine: LinuxMachine,
  handle: string,
  onOutput: (chunk: Buffer) => void,
): Promise<Client> {
  const ready = Promise.withResolvers<true>();
  const decoder = new TextDecoder();
  let said = '';
  const program = await machine.start(RUN, [`${machine.state}/${handle}`, handle], {
    onErrors: (chunk) => {
      said += decoder.decode(chunk, { stream: true });
      if (said.includes(READY)) {
        ready.resolve(true);
      }
    },
    onOutput,
  });
  const finish = async (): Promise<string> => {
    await program.ended;
    return said;
  };
  return { drop: program.drop, ended: finish(), ready: ready.promise, send: program.send };
}

/** Saves the handle first, and then sends the command. */
async function passGate(
  machine: LinuxMachine,
  { ended, ready, send }: Client,
  {
    handle,
    request,
    stopped,
  }: {
    readonly handle: string;
    readonly request: CommandRequest;
    readonly stopped: Promise<Error>;
  },
): Promise<void> {
  const first = await Promise.race([ready, ended, stopped]);
  if (first instanceof Error) {
    throw first;
  }
  if (first !== true) {
    throw await machine.explain(first);
  }
  await request.onReady(handle);
  await send(writeCommand(request, handle));
}
