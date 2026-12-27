import { exists } from 'node:fs/promises';
import path from 'node:path';

import { RECIPE_FILE } from '@udon/environment';
import type { UdonEvent } from '@udon/events';
import { findProject, openRecord } from '@udon/workspace';
import type { ProjectPlaces } from '@udon/workspace';

/** Remembers that the project has a recipe. This comes before an agent can delete it. */
export async function noteRecipe(record: ProjectPlaces, project: string): Promise<void> {
  if (await hasRecipe(project)) {
    record.noteRecipe(project);
  }
}

/** Tells the developer that the recipe is gone, because nobody installs anything without it. */
export async function tellLostRecipe(
  record: ProjectPlaces,
  project: string,
  onEvent: (event: UdonEvent) => void,
): Promise<void> {
  if (!record.hadRecipe(project) || (await hasRecipe(project))) {
    return;
  }
  onEvent({
    reason: `The project had this file before, and now it is gone. Bring it back, or choose another place with /sandbox or --sandbox none.`,
    seconds: 0,
    state: 'failed',
    title: `find ${RECIPE_FILE}`,
    type: 'environment',
  });
}

/** The recipe of the project. Empty when it has none. */
export async function readRecipe(repo: string): Promise<string> {
  const file = Bun.file(path.join(await findProject(repo), RECIPE_FILE));
  return (await file.exists()) ? file.text() : '';
}

/**
 * Gives true once for each project without a recipe. A folder without git can be anything, for
 * example the downloads of the developer, so it gets no hint.
 */
export async function takeSetupHint(home: string, repo: string): Promise<boolean> {
  const project = await findProject(repo);
  if (!(await exists(path.join(project, '.git'))) || (await hasRecipe(project))) {
    return false;
  }
  using record = await openRecord(home);
  return !record.hadRecipe(project) && record.takeSetupHint(project);
}

async function hasRecipe(project: string): Promise<boolean> {
  return Bun.file(path.join(project, RECIPE_FILE)).exists();
}
