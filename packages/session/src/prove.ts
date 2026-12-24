import { mkdir } from 'node:fs/promises';
import path from 'node:path';

import { listServerPorts, readRecipe, RECIPE_FILE } from '@udon/environment';
import type { Recipe } from '@udon/environment';
import type { SandboxProvider } from '@udon/provider-api';
import { findProject, openRecord, refuseHome } from '@udon/workspace';

import { openBuilder, saveState } from './builder.ts';
import { prepareSandbox } from './environment.ts';
import { findProvider } from './open-workplace.ts';
import { checkProject } from './try-recipe.ts';
import type { Watcher } from './try-recipe.ts';

export interface ProveOptions extends Watcher {
  readonly home: string;
  readonly repo: string;
  readonly sandbox: string;
  readonly sandboxes: readonly SandboxProvider[];
}

/**
 * Runs the recipe in a new sandbox, and then the check of the project. It works on a copy, so
 * nothing changes in the project. Gives false when something failed.
 */
export async function proveEnvironment(options: ProveOptions): Promise<boolean> {
  const { home, onNews, onOutput, repo } = options;
  const project = await findProject(repo);
  // It can be the first command that somebody runs.
  await mkdir(home, { mode: 0o700, recursive: true });
  await refuseHome(project, home);
  const recipe = await loadRecipe(project);
  const provider = await findProvider(options.sandboxes, options.sandbox);
  await using resources = new AsyncDisposableStack();
  const { files, folder, sandbox } = await openBuilder(project, provider, resources);
  await trust(home, project, recipe);
  const environment = resources.use(
    prepareSandbox(files, { own: folder, there: sandbox.folder }, { onNews, onOutput }),
  );
  const { hasInstalled, problem } = await environment.first;
  if (problem !== undefined) {
    return false;
  }
  // This comes before the check, which can leave files of its own.
  if (hasInstalled) {
    // The files of a database are only whole after its end.
    await environment.stop();
    await saveState(sandbox, { folder, project });
  }
  return await checkProject({ environment, files, sandbox }, recipe, {
    ...options,
    signal: undefined,
  });
}

/** Who tries a recipe allows it. */
async function trust(home: string, project: string, recipe: Recipe): Promise<void> {
  using record = await openRecord(home);
  record.trust(project, listServerPorts(recipe));
}

async function loadRecipe(project: string): Promise<Recipe> {
  const file = Bun.file(path.join(project, RECIPE_FILE));
  if (!(await file.exists())) {
    throw new Error(`This project has no ${RECIPE_FILE}.`);
  }
  return readRecipe(await file.text());
}
