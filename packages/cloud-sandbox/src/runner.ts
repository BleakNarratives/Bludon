import { createCommandRunner } from '@udon/command-runner';
import type { CommandRunner } from '@udon/provider-api';

import type { CloudMachine } from './machine.ts';
import { ask, explain, shell, start } from './program.ts';
import type { Place } from './program.ts';

const STATE = '/run/udon';
/** Much shorter than the time until a machine sleeps by itself. */
const AWAKE_MS = 120_000;

/** Runs commands in a machine, and keeps it awake while one runs. */
export function createMachineRunner(place: Place): CommandRunner {
  const { machine, title } = place;
  const runner = createCommandRunner({
    ask: async (script, args) => ask(place, script, args),
    explain: (errors) => explain(title, errors),
    start: async (script, args, listener) => {
      const { end, ended, kill, write } = await start(machine, shell(script, args), listener);
      return {
        drop: () => {
          void Promise.allSettled([kill()]);
        },
        ended: waitForEnd(ended),
        send: async (text) => {
          await write(text);
          await end();
        },
      };
    },
    state: STATE,
  });
  return {
    ...runner,
    run: async (request) => {
      using awake = new DisposableStack();
      awake.defer(keepAwake(machine));
      return await runner.run(request);
    },
  };
}

/** The program says its own exit code, so this one does not count. */
async function waitForEnd(ended: Promise<number>): Promise<void> {
  await ended;
}

/** Gives what lets the machine sleep again. */
function keepAwake({ stayAwake }: CloudMachine): () => void {
  if (stayAwake === undefined) {
    return () => {
      // The company sees that the command runs.
    };
  }
  const extend = (): void => {
    // The command says what is wrong with the machine. A machine that sleeps wakes for the command.
    void Promise.allSettled([stayAwake()]);
  };
  extend();
  const timer = setInterval(extend, AWAKE_MS);
  return () => {
    clearInterval(timer);
  };
}
