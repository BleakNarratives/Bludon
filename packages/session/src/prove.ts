import { mkdir } from 'node:fs/promises';
import path from 'node:path';

import { listServerPorts, readRecipe, RECIPE_FILE } from '@udon/environment';
import type { Recipe } from '@udon/environment';
import type { SandboxProvider } from '@udon/provider-api';
import { findProject, openRecord, refuseHome } from '@udon/workspace';

import { openBuilder, saveState } from './builder.ts';
import { prepareSandbox } from './environment.ts';
import type { SandboxEnvironment } from './environment.ts';
import { findProvider } from './find-provider.ts';
import type { AskRemote } from './find-provider.ts';
import { RecipeGate } from './recipe-gate.ts';
import type { GateOptions } from './recipe-gate.ts';
import { checkProject } from './try-recipe.ts';
import type { Watcher } from './try-recipe.ts';

export interface ProveOptions extends Watcher {
  readonly home: string;
  readonly repo: string;
  readonly sandbox: string;
  readonly sandboxes: readonly SandboxProvider[];
  /** Asks before the recipe gets secrets. Without it, the recipe runs without them. */
  readonly dialog: GateOptions['dialog'];
  /** Asks before the files go to another computer. */
  readonly onRemote: AskRemote | undefined;
}

/**
 * Runs the recipe in a new sandbox, and then the check of the project. It works on a copy, so
 * nothing changes in the project. Gives false when something failed.
 */
export async function proveEnvironment(options: ProveOptions): Promise<boolean> {
  const { home, onNews, onOutput } = options;
  const project = await findProject(options.repo);
  // It can be the first command that somebody runs.
  await mkdir(home, { mode: 0o700, recursive: true });
  await refuseHome(project, home);
  // This fails before a container starts.
  await loadRecipe(project);
  using record = await openRecord(home);
  const provider = await findProvider({
    ask: options.onRemote,
    name: options.sandbox,
    project,
    record,
    sandboxes: options.sandboxes,
  });
  await using resources = new AsyncDisposableStack();
  const { files, folder, sandbox } = await openBuilder(project, { provider }, resources);
  // The gate reads the same copy, so the developer allows exactly what runs here.
  const recipe = await loadRecipe(folder);
  // Who tries a recipe allows its commands. The secrets need a yes of their own.
  record.trust(project, listServerPorts(recipe));
  const gate = new RecipeGate({
    dialog: options.dialog,
    onNews,
    project,
    record,
    waits: true,
  });
  const runner = gate.hider.wrap(files.runner);
  const environment = resources.use(
    prepareSandbox(
      { list: files.list, runner },
      { own: folder, there: sandbox.folder },
      { gate, onNews, onOutput },
    ),
  );
  const { hasInstalled, problem } = await environment.first;
  if (problem !== undefined) {
    return false;
  }
  // This comes before the check, which can leave files of its own. What a program did with a secret
  // Must not be in an image, so the next session makes one without them.
  if (hasInstalled && recipe.secrets.length === 0) {
    await saveAfterStop(environment, sandbox, { folder, project });
  }
  return await checkProject({ environment, runner, sandbox }, recipe, {
    ...options,
    signal: undefined,
  });
}

/** The files of a database are only whole after its end. */
async function saveAfterStop(
  environment: SandboxEnvironment,
  ...state: Parameters<typeof saveState>
): Promise<void> {
  await environment.stop();
  await saveState(...state);
}

async function loadRecipe(project: string): Promise<Recipe> {
  const file = Bun.file(path.join(project, RECIPE_FILE));
  if (!(await file.exists())) {
    throw new Error(`This project has no ${RECIPE_FILE}.`);
  }
  return readRecipe(await file.text());
}
