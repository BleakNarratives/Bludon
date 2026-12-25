import path from 'node:path';

import { readRecipe, RECIPE_FILE } from '@udon/environment';
import type { SandboxProvider } from '@udon/provider-api';
import type { SharedFiles, Trust } from '@udon/workspace';

import { openBuilder } from './builder.ts';
import { prepareSandbox } from './environment.ts';
import { openOutputFile } from './output.ts';
import type { OutputFile } from './output.ts';
import type { RecipeGate } from './recipe-gate.ts';
import { nameState } from './saved-state.ts';

const TIME_LIMIT_SECONDS = 1800;
/** The step before the recipe. When it fails, the project did nothing wrong. */
export const COPIES = 'copy the files into a new sandbox';

/** Which files a check looked at. */
export interface FileVersion {
  readonly id: string;
  readonly files: number;
}

export interface CheckResult {
  /** Null when the command did not end, or did not start. */
  readonly exitCode: number | null;
  readonly output: string;
  /** What failed before the command could start. Empty for the command itself. */
  readonly step: string;
}

export interface CheckWatcher {
  readonly signal: AbortSignal;
  readonly onStep: (step: string) => void;
}

/** Runs the check of the project where nothing of the session is, except for its files. */
export interface CleanCheck {
  /** The name of the sandbox provider. */
  readonly place: string;
  /** Its sandboxes cost money, so only the developer starts a check there. */
  readonly isRemote: boolean;
  /** Gives the command. Rejects with the reason when there is none. */
  readonly findCommand: () => Promise<string>;
  readonly readVersion: () => Promise<FileVersion>;
  readonly run: (watcher: CheckWatcher) => Promise<CheckResult>;
}

export interface CleanCheckOptions {
  readonly files: Pick<SharedFiles, 'list' | 'sync'>;
  /** Where the session works on this computer. */
  readonly folder: string;
  readonly gate: Pick<RecipeGate, 'hider' | 'load'>;
  readonly project: string;
  readonly provider: SandboxProvider;
  readonly record: Pick<Trust, 'isTrusted'>;
}

export function createCleanCheck(options: CleanCheckOptions): CleanCheck {
  const { files, folder, project, provider, record } = options;
  return {
    findCommand: async () => {
      const command = await readCommand(folder);
      if (!record.isTrusted(project)) {
        throw new Error('You did not allow the recipe of this project, so its check cannot run.');
      }
      return command;
    },
    isRemote: provider.isRemote === true,
    place: provider.name,
    readVersion: async () => {
      await files.sync();
      const list = await files.list();
      const text = JSON.stringify([...list].toSorted(([one], [other]) => (one < other ? -1 : 1)));
      return { files: list.size, id: new Bun.CryptoHasher('sha256').update(text).digest('hex') };
    },
    run: async (watcher) => {
      const output = await openOutputFile();
      let result: Omit<CheckResult, 'output'> = { exitCode: null, step: '' };
      const noted: CheckWatcher = {
        onStep: (step) => {
          result = { exitCode: null, step };
          watcher.onStep(step);
        },
        signal: watcher.signal,
      };
      try {
        const state = { isSaved: true, output };
        const ended =
          (await runIn(options, noted, state)) ??
          (await runIn(options, noted, { ...state, isSaved: false }));
        result = ended ?? result;
      } catch (error) {
        watcher.signal.throwIfAborted();
        output.add(Buffer.from(`\n${describe(error)}\n`));
      }
      return { ...result, output: await output.finish() };
    },
  };
}

async function readCommand(folder: string): Promise<string> {
  const file = Bun.file(path.join(folder, RECIPE_FILE));
  const command = (await file.exists()) ? readRecipe(await file.text()).check : undefined;
  if (command === undefined) {
    throw new Error(
      `${RECIPE_FILE} has no "check", so Udon does not know how to test this project. To get one: udon setup`,
    );
  }
  return command;
}

interface Start {
  /** Starts with what a builder saved for the project. The agent never had that sandbox. */
  readonly isSaved: boolean;
  readonly output: OutputFile;
}

/** Gives nothing when the saved start does not fit any more, because then it is not clean. */
async function runIn(
  { folder, gate, project, provider }: CleanCheckOptions,
  { onStep, signal }: CheckWatcher,
  { isSaved, output }: Start,
): Promise<Omit<CheckResult, 'output'> | undefined> {
  await using resources = new AsyncDisposableStack();
  onStep(COPIES);
  const from = isSaved ? await nameState(project, folder) : undefined;
  const copy = await openBuilder(folder, { from, provider }, resources);
  signal.throwIfAborted();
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
        onOutput: output.add,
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
  const command = await readCommand(copy.folder);
  onStep('');
  const exitCode = await runner.run({
    command,
    cwd: copy.sandbox.folder,
    env,
    onOutput: output.add,
    onReady: () => {
      // The sandbox goes with this process.
    },
    signal,
    timeoutSeconds: TIME_LIMIT_SECONDS,
  });
  return { exitCode, step: '' };
}

function describe(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.startsWith('timeout:') ? `It did not end in ${TIME_LIMIT_SECONDS} seconds.` : text;
}
