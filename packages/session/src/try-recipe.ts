import { lstat, rm } from 'node:fs/promises';
import path from 'node:path';

import { readRecipe, RECIPE_FILE } from '@udon/environment';
import type { Recipe, StepNews } from '@udon/environment';
import type { CommandRunner, SandboxProvider } from '@udon/provider-api';

import { openBuilder } from './builder.ts';
import type { Copy } from './builder.ts';
import { prepareSandbox } from './environment.ts';
import type { SandboxEnvironment } from './environment.ts';

export interface Watcher {
  readonly onNews: (news: StepNews) => void;
  readonly onOutput: (chunk: Buffer) => void;
  /** Says what Udon does after the steps. */
  readonly onStage: (title: string) => void;
}

export interface TrialOptions extends Watcher {
  /** The files that the recipe works with. They do not change. */
  readonly folder: string;
  readonly provider: SandboxProvider;
  readonly signal: AbortSignal | undefined;
}

export type TryRecipe = (
  text: string,
  watcher: Watcher,
  signal: AbortSignal | undefined,
) => Promise<boolean>;

/** Runs a recipe that nobody saved yet in an empty sandbox. Gives false when something failed. */
export async function tryRecipe(text: string, options: TrialOptions): Promise<boolean> {
  const recipe = readRecipe(text);
  if (recipe.check === undefined) {
    throw new Error('The recipe needs a "check", because nothing else shows that it works.');
  }
  const { onNews, onOutput, provider, signal } = options;
  await using resources = new AsyncDisposableStack();
  const copy = await openBuilder(options.folder, { provider }, resources);
  await writeRecipe(copy.folder, text);
  const environment = resources.use(
    prepareSandbox(
      copy.files,
      { own: copy.folder, there: copy.sandbox.folder },
      { onNews, onOutput },
    ),
  );
  if (recipe.secrets.length > 0) {
    options.onStage(`The proof runs without these secrets: ${recipe.secrets.join(', ')}`);
  }
  const { problem } = await environment.prepare(signal);
  if (problem !== undefined) {
    return false;
  }
  await environment.stop();
  return await checkProject(
    { environment, runner: copy.files.runner, sandbox: copy.sandbox },
    recipe,
    options,
  );
}

/** The project can have a link here. The copy has it too, and it leads to the real file. */
async function writeRecipe(copy: string, text: string): Promise<void> {
  const file = path.join(copy, RECIPE_FILE);
  const folder = path.dirname(file);
  const found = await lstat(folder).catch(() => null);
  if (found?.isSymbolicLink() === true) {
    await rm(folder);
  }
  await rm(file, { force: true });
  await Bun.write(file, text);
}

/**
 * Starts the programs again, as a new session does, and then runs the check of the project.
 * `prepare` runs a second time before it, because that also happens in the life of a sandbox.
 */
export async function checkProject(
  {
    environment,
    runner,
    sandbox,
  }: Pick<Copy, 'sandbox'> & {
    readonly environment: SandboxEnvironment;
    readonly runner: CommandRunner;
  },
  { check, prepare }: Recipe,
  { onOutput, onStage, signal }: Pick<TrialOptions, 'onOutput' | 'onStage' | 'signal'>,
): Promise<boolean> {
  const { env, problem } = await environment.prepare(signal);
  if (problem !== undefined) {
    return false;
  }
  const stages = [
    { command: prepare?.run, title: 'Runs prepare a second time' },
    { command: check, title: 'Checks the project' },
  ];
  for (const { command, title } of stages) {
    if (command !== undefined) {
      onStage(`${title}: ${command}`);
      const exitCode = await runner.run({
        command,
        cwd: sandbox.folder,
        env,
        onOutput,
        onReady: () => {
          // Nobody goes on with this sandbox.
        },
        signal,
      });
      if (exitCode !== 0) {
        return false;
      }
    }
  }
  return true;
}
