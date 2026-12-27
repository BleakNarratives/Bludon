import { mkdir } from 'node:fs/promises';

import { findProject, openRecord } from '@udon/workspace';

import { NO_SANDBOX } from './job-places.ts';
import { noteRecipe } from './known-recipe.ts';

export { NO_SANDBOX } from './job-places.ts';

/** Where a new session of a project starts. */
export interface UsualPlace {
  readonly place: string;
  /** The developer chose it. Otherwise the recipe decides. */
  readonly isChosen: boolean;
  /** Where a session starts when the recipe decides. */
  readonly byRecipe: string;
}

/**
 * A project with a recipe opens in a container. Without one, a container has none of the tools that
 * the project needs, so the session works in its folder. A recipe that is gone changes nothing:
 * an agent in a sandbox can delete the file, and that must not take the wall away.
 */
export async function findUsualPlace(home: string, repo: string): Promise<UsualPlace> {
  const project = await findProject(repo);
  await mkdir(home, { mode: 0o700, recursive: true });
  using record = await openRecord(home);
  const chosen = record.findPlace(project);
  await noteRecipe(record, project);
  const byRecipe = record.hadRecipe(project) ? 'local' : NO_SANDBOX;
  return { byRecipe, isChosen: chosen !== null, place: chosen ?? byRecipe };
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
