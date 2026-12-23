import path from 'node:path';

import type { Sandbox } from '@udon/provider-api';

import { CommitSync } from './commits.ts';
import type { Git } from './git.ts';
import { OwnCommits } from './own-commits.ts';
import type { Privacy } from './privacy.ts';
import { openOwnGit } from './record-of-files.ts';
import type { SandboxCommits } from './sandbox-commits.ts';
import type { Trees } from './trees.ts';
import { createUnsafeCheck } from './unsafe.ts';

export type { CommitSync } from './commits.ts';

export async function openCommits(options: {
  readonly folder: string;
  readonly git: Git;
  readonly privacy: Privacy;
  /** Gives the tree that the folder of the developer has now. */
  readonly readFolder: () => string;
  readonly remote: SandboxCommits;
  readonly sandbox: Sandbox;
  readonly state: string;
  readonly trees: Trees;
}): Promise<CommitSync> {
  const { folder, git, privacy, readFolder, remote, sandbox, state: place, trees } = options;
  return new CommitSync({
    file: path.join(place, `commits-${sandbox.id}.json`),
    folder,
    git,
    isUnsafe: createUnsafeCheck(trees, privacy, readFolder),
    own: new OwnCommits(openOwnGit(folder), place),
    remote,
  }).load();
}
