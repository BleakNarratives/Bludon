import { exists } from 'node:fs/promises';
import path from 'node:path';

import type { Sandbox } from '@udon/provider-api';

import { openGit, readLine } from './git.ts';
import type { Git } from './git.ts';
import { isId } from './head.ts';
import { openOwnGit } from './record-of-files.ts';
import { runScript } from './sandbox-script.ts';

const FAILED = 128;

/** Says if there are files that Udon has not brought out, and then where each branch and stash is. */
const LOOK = `
  if [ ! -e "$GIT_DIR/ready" ]; then echo work; exit 0; fi
  rm -f "$GIT_DIR/index.lock"
  git add -A --ignore-errors || [ $? = 1 ] || exit 1
  tree=$(git write-tree) || exit 1
  if [ "$tree" != "$KNOWN" ]; then echo work; exit 0; fi
  git ls-files --stage | sed -n 's/^160000 [^	]*	//p' | while read -r name; do
    if [ -e "$name/.git" ]; then echo work; fi
  done
  unset GIT_DIR GIT_WORK_TREE
  git rev-parse --quiet --verify HEAD
  git for-each-ref --format='%(objectname)' || exit 1
`;

export interface OldPlace {
  /** The files of the job on this computer. */
  readonly folder: string;
  readonly state: string;
}

/**
 * Says if a sandbox holds work that is nowhere else, for example after a crash. It changes nothing
 * on this computer. Files that git ignores do not count, and an unclear answer is a yes.
 */
export async function hasSandboxWork(
  { folder, state }: OldPlace,
  sandbox: Sandbox,
): Promise<boolean> {
  if (!(await isRecord(state))) {
    return true;
  }
  const known = await readTree(openGit(state, folder), `refs/udon/sandbox/${sandbox.id}`);
  const output = await runScript(sandbox, LOOK, { KNOWN: known });
  return hasOtherCommits(output, folder);
}

/**
 * Says if one of these commits is missing in a folder. It must have a name there, or a place in the
 * history of a branch, because git deletes the others after a while.
 */
export async function hasOtherCommits(list: string, folder: string): Promise<boolean> {
  const ids = list.split('\n').filter((id) => id !== '');
  if (ids.length === 0) {
    return false;
  }
  // The agent controls the list. Anything but an id could reach git as an option.
  if (!ids.every((id) => isId(id)) || !(await exists(path.join(folder, '.git')))) {
    return true;
  }
  const { exitCode, output } = await openOwnGit(folder)(
    ['rev-list', '--max-count=1', '--stdin', '--not', '--all', '--reflog'],
    { answers: [0, FAILED], input: `${ids.join('\n')}\n` },
  );
  return exitCode !== 0 || output.length > 0;
}

export async function isRecord(state: string): Promise<boolean> {
  return exists(path.join(state, 'ready'));
}

/** Gives an empty text when the record does not have it. */
export async function readTree(git: Git, reference: string): Promise<string> {
  return readLine(
    git(['rev-parse', '--quiet', '--verify', `${reference}^{tree}`], { answers: [0, 1, FAILED] }),
  );
}
