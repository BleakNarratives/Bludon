import { mkdir } from 'node:fs/promises';
import path from 'node:path';

import { RECIPE_FILE } from '@udon/environment';
import { findProject, openRecord } from '@udon/workspace';

import { NO_SANDBOX } from './job-places.ts';

export { NO_SANDBOX } from './job-places.ts';

/** Where a new session of a project starts. */
export interface UsualPlace {
  readonly place: string;
  /** The developer chose it. Otherwise the recipe decides. */
  readonly isChosen: boolean;
}

/**
 * A project with a recipe opens in a container. Without one, a container has none of the tools that
 * the project needs, so the session works in its folder.
 */
export async function findUsualPlace(home: string, repo: string): Promise<UsualPlace> {
  const project = await findProject(repo);
  await mkdir(home, { mode: 0o700, recursive: true });
  using record = await openRecord(home);
  const chosen = record.findPlace(project);
  if (chosen !== null) {
    return { isChosen: true, place: chosen };
  }
  const hasRecipe = await Bun.file(path.join(project, RECIPE_FILE)).exists();
  return { isChosen: false, place: hasRecipe ? 'local' : NO_SANDBOX };
}

/** Null lets the recipe decide again. */
export async function saveUsualPlace(
  home: string,
  repo: string,
  place: string | null,
): Promise<void> {
  const project = await findProject(repo);
  using record = await openRecord(home);
  record.savePlace(project, place);
}
