import { RECIPE_FILE } from '@udon/environment';
import type { Sandbox, SandboxProvider } from '@udon/provider-api';

import { openBuilder } from './builder.ts';
import { prepareSandbox } from './environment.ts';
import type { RecipeGate } from './recipe-gate.ts';
import { nameState } from './saved-state.ts';

export const TIME_LIMIT_SECONDS = 1800;
/** The step before the recipe. When it fails, the project did nothing wrong. */
export const COPIES = 'copy the files into a new sandbox';

export interface CleanPlace {
  /** The files of the project on this computer. */
  readonly folder: string;
  readonly gate: Pick<RecipeGate, 'hider' | 'load'>;
  readonly project: string;
  readonly provider: SandboxProvider;
}

export interface CleanRun {
  /** Reads the command from the copy that the sandbox gets. */
  readonly findCommand: (copy: string) => Promise<string> | string;
  /** Looks at the sandbox before anything of the project runs. Rejects when it is not right. */
  readonly inspect?: (sandbox: Sandbox) => Promise<void>;
  /** Starts with what a builder saved for the project. The agent never had that sandbox. */
  readonly isSaved: boolean;
  readonly onOutput: (chunk: Buffer) => void;
  /** Empty when the command itself starts. */
  readonly onStep: (step: string) => void;
  readonly signal: AbortSignal | undefined;
}

export interface CleanEnd {
  /** Null when the command did not start. */
  readonly exitCode: number | null;
  /** What failed before the command could start. Empty for the command itself. */
  readonly step: string;
}

/**
 * Runs the recipe and then one command in a sandbox that nobody used. Gives nothing when the saved
 * start does not fit any more, because then it is not clean.
 */
export async function runClean(
  { folder, gate, project, provider }: CleanPlace,
  { findCommand, inspect, isSaved, onOutput, onStep, signal }: CleanRun,
): Promise<CleanEnd | undefined> {
  await using resources = new AsyncDisposableStack();
  onStep(COPIES);
  const from = isSaved ? await nameState(project, folder) : undefined;
  const copy = await openBuilder(folder, { from, provider }, resources);
  signal?.throwIfAborted();
  await inspect?.(copy.sandbox);
  const runner = gate.hider.wrap(copy.files.runner);
  let step = '';
  const environment = resources.use(
    prepareSandbox(
      { list: copy.files.list, runner },
      { own: copy.folder, there: copy.sandbox.folder },
      {
        gate,
        onNews: ({ title }) => {
          step = title;
          onStep(title);
        },
        onOutput,
        refusesOld: isSaved,
      },
    ),
  );
  const { env, isOld, problem } = await environment.prepare(signal);
  if (isOld === true) {
    return undefined;
  }
  if (problem !== undefined) {
    return { exitCode: null, step: step === '' ? RECIPE_FILE : step };
  }
  const command = await findCommand(copy.folder);
  onStep('');
  const exitCode = await runner.run({
    command,
    cwd: copy.sandbox.folder,
    env,
    onOutput,
    onReady: () => {
      // The sandbox goes with this process.
    },
    signal,
    timeoutSeconds: TIME_LIMIT_SECONDS,
  });
  return { exitCode, step: '' };
}
