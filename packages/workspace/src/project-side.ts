import { rm } from 'node:fs/promises';
import path from 'node:path';

import type { Place } from './engine.ts';
import { openFolder } from './folder-side.ts';
import type { Git } from './git.ts';
import { openHistory } from './history.ts';
import type { Privacy } from './privacy.ts';
import type { Trees } from './trees.ts';

export interface ProjectOptions {
  /** The folder that the copy came from. */
  readonly project: string;
  readonly state: string;
  readonly git: Git;
  readonly trees: Trees;
  readonly privacy: Privacy;
}

/** Opens the project beside the copy. Both have their files in one record. */
export async function openProject(
  { git, privacy, project, state, trees }: ProjectOptions,
  base: string,
): Promise<Place> {
  const index = path.join(state, 'project-index');
  // Only one Udon has the job, so a lock that is still here comes from a crash.
  await rm(`${index}.lock`, { force: true });
  const own: Git = async (args, { env = {}, ...options } = {}) =>
    git(args, {
      ...options,
      env: { GIT_INDEX_FILE: index, GIT_WORK_TREE: project, ...env },
      folder: project,
    });
  const history = await openHistory({
    git: own,
    reference: 'refs/udon/project',
    start: () => base,
    trees,
  });
  // Git tracks some files although an ignore rule names them. Only the list knows them.
  await own(['read-tree', history.tree()]);
  return { history, side: openFolder(project, own, privacy) };
}
