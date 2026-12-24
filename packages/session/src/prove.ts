import { mkdir } from 'node:fs/promises';
import path from 'node:path';

import { readRecipe, RECIPE_FILE } from '@udon/environment';
import type { Recipe, StepNews } from '@udon/environment';
import type { SandboxProvider } from '@udon/provider-api';
import { findProject, openRecord, refuseHome } from '@udon/workspace';

import { openBuilder, saveState } from './builder.ts';
import { prepareSandbox } from './environment.ts';
import { findProvider } from './open-workplace.ts';

export interface ProveOptions {
  readonly home: string;
  readonly repo: string;
  readonly sandbox: string;
  readonly sandboxes: readonly SandboxProvider[];
  readonly onNews: (news: StepNews) => void;
  readonly onOutput: (chunk: Buffer) => void;
  /** The check of the project starts now. */
  readonly onCheck: (command: string) => void;
}

/**
 * Runs the recipe in a new sandbox, and then the check of the project. It works on a copy, so
 * nothing changes in the project. Gives false when something failed.
 */
export async function proveEnvironment(options: ProveOptions): Promise<boolean> {
  const { home, onCheck, onNews, onOutput, repo } = options;
  const project = await findProject(repo);
  // It can be the first command that somebody runs.
  await mkdir(home, { mode: 0o700, recursive: true });
  await refuseHome(project, home);
  const { check } = await loadRecipe(project);
  const provider = await findProvider(options.sandboxes, options.sandbox);
  await using resources = new AsyncDisposableStack();
  const { files, folder, sandbox } = await openBuilder(project, provider, resources);
  await trust(home, project);
  const environment = resources.use(
    prepareSandbox(files, { own: folder, there: sandbox.folder }, { onNews, onOutput }),
  );
  const { env, problem } = await environment.prepare();
  if (problem !== undefined) {
    return false;
  }
  // The check can leave files of its own, so this comes before it.
  await saveState(sandbox, { folder, project });
  if (check === undefined) {
    return true;
  }
  onCheck(check);
  const exitCode = await files.runner.run({
    command: check,
    cwd: sandbox.folder,
    env,
    onOutput,
    onReady: () => {
      // Nobody goes on with this sandbox.
    },
  });
  return exitCode === 0;
}

/** Who tries a recipe allows it. */
async function trust(home: string, project: string): Promise<void> {
  using record = await openRecord(home);
  record.trust(project);
}

async function loadRecipe(project: string): Promise<Recipe> {
  const file = Bun.file(path.join(project, RECIPE_FILE));
  if (!(await file.exists())) {
    throw new Error(`This project has no ${RECIPE_FILE}.`);
  }
  return readRecipe(await file.text());
}
