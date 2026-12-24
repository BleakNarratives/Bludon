import { createCommandRunner } from '@udon/command-runner';
import type { Listener, Program } from '@udon/command-runner';
import type { CommandRunner } from '@udon/provider-api';

import { ask, explain } from './engines.ts';
import type { Engine } from './engines.ts';
import { openGate } from './gate.ts';

interface Place {
  readonly engine: Engine;
  readonly container: string;
  /** The folder in the container for what Udon knows about its commands. */
  readonly state: string;
}

/** Runs commands in a container, each through a program of the engine. */
export function createContainerRunner({ container, engine, state }: Place): CommandRunner {
  const shell = (script: string, args: readonly string[]): readonly string[] => [
    container,
    'sh',
    '-c',
    script,
    'udon',
    ...args,
  ];
  return createCommandRunner({
    ask: async (script, args) => {
      const { errors, exitCode, output } = await ask(engine, ['exec', ...shell(script, args)]);
      if (exitCode !== 0) {
        throw await explain(engine, errors);
      }
      return new TextDecoder().decode(output);
    },
    explain: async (errors) => explain(engine, errors),
    start: (script, args, listener) =>
      start([engine.program, 'exec', '--interactive', ...shell(script, args)], listener),
    state,
  });
}

function start(command: readonly string[], { onErrors, onOutput }: Listener): Program {
  const child = Bun.spawn([...command], {
    stderr: 'pipe',
    stdin: 'pipe',
    stdout: 'pipe',
    windowsHide: true,
  });
  const forward = async (): Promise<void> => {
    for await (const chunk of child.stdout) {
      onOutput(Buffer.from(chunk));
    }
  };
  const listen = async (): Promise<void> => {
    for await (const chunk of child.stderr) {
      onErrors(chunk);
    }
  };
  const finish = async (): Promise<void> => {
    await Promise.all([listen(), forward(), child.exited]);
  };
  return {
    drop: () => {
      child.kill('SIGKILL');
    },
    ended: finish(),
    send: async (text) => openGate(child.stdin, text),
  };
}
