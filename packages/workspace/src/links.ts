import path from 'node:path';

import type { FileChange, Trees } from './trees.ts';

const LINK_MODE = '120000';
const GIT_FOLDER = '.git';

/**
 * Gives the links that lead out of the project. In the folder of the developer, such a link could
 * make a tool write to a file that has nothing to do with the job.
 */
export async function findOutsideLinks(
  trees: Trees,
  changes: readonly FileChange[],
): Promise<readonly string[]> {
  const found: string[] = [];
  for (const { after, path: name } of changes) {
    if (after?.mode === LINK_MODE) {
      const target = Buffer.from(await trees.readContent(after.content)).toString();
      if (isOutside(name, target)) {
        found.push(name);
      }
    }
  }
  return found;
}

function isOutside(name: string, target: string): boolean {
  if (path.posix.isAbsolute(target) || path.win32.isAbsolute(target)) {
    return true;
  }
  const parts = target.split('/');
  const down = parts.findIndex((part) => part !== '..' && part !== '.' && part !== '');
  // A step up after a step down can start from the target of another link.
  if (down !== -1 && parts.slice(down).includes('..')) {
    return true;
  }
  const place = path.posix.join(path.posix.dirname(name), target);
  // The repository of git is no part of the project. A hook that is written there runs later.
  const isGit = place.split('/').some((part) => part.toLowerCase() === GIT_FOLDER);
  return isGit || place === '..' || place.startsWith('../');
}
