import { mkdir } from 'node:fs/promises';
import path from 'node:path';

import { createGit, readLine } from './git.ts';
import type { Git } from './git.ts';
import { openOwnGit } from './record-of-files.ts';

const FAILED = 128;
const BASE = 'refs/udon/base';
/** The sync brings only commits of a branch into a sandbox. */
const BRANCH = 'udon-proof';
/** Git needs these to reach the remote as it does for the developer. */
const NETWORK = [
  'ALL_PROXY',
  'GIT_ASKPASS',
  'GIT_SSH_COMMAND',
  'HTTPS_PROXY',
  'HTTP_PROXY',
  'NO_PROXY',
  'SSH_AGENT_PID',
  'SSH_ASKPASS',
  'SSH_AUTH_SOCK',
];

/** The commit that the developer is on, next to the branch that it wants to go to. */
export interface WorkCommit {
  readonly id: string;
  readonly base: {
    /** The newest commit of the base branch. */
    readonly id: string;
    readonly name: string;
    /** The work has all commits of the base branch. */
    readonly isIn: boolean;
  };
  /** The folder has work that is in no commit. */
  readonly hasMore: boolean;
  /** Gives a file as the commit has it. */
  readonly read: (file: string) => Promise<string | undefined>;
  /** Writes exactly the files of the commit into a new folder, with a `.git` of its own. */
  readonly copyTo: (folder: string) => Promise<void>;
}

/** Asks the remote for the base branch, because the one on this computer can be old. */
export async function findCommit(
  project: string,
  baseName: string | undefined,
): Promise<WorkCommit> {
  const own = openOwnGit(project);
  const id = await readLine(own(['rev-parse', '--verify', 'HEAD'], { answers: [0, FAILED] }));
  if (id === '') {
    throw new Error('There is no commit here, so there is nothing to prove.');
  }
  const name = baseName ?? (await findBase(openRemoteGit(project)));
  await openRemoteGit(project)([
    'fetch',
    '--quiet',
    '--no-tags',
    '--no-write-fetch-head',
    'origin',
    `+refs/heads/${name}:${BASE}`,
  ]);
  const base = await readLine(own(['rev-parse', '--verify', BASE]));
  const [ancestor, changes] = await Promise.all([
    own(['merge-base', '--is-ancestor', base, id], { answers: [0, 1] }),
    readLine(own(['status', '--porcelain'])),
  ]);
  return {
    base: { id: base, isIn: ancestor.exitCode === 0, name },
    copyTo: async (folder) => {
      await mkdir(path.dirname(folder), { recursive: true });
      await own(['clone', '--quiet', '--no-checkout', '--no-local', project, folder]);
      await openOwnGit(folder)(['checkout', '--quiet', '-B', BRANCH, id]);
    },
    hasMore: changes !== '',
    id,
    read: async (file) => {
      const { exitCode, output } = await own(['cat-file', 'blob', `${id}:${file}`], {
        answers: [0, FAILED],
      });
      return exitCode === 0 ? output.toString() : undefined;
    },
  };
}

async function findBase(git: Git): Promise<string> {
  const { output } = await git(['ls-remote', '--symref', 'origin', 'HEAD']);
  const name = /^ref: refs\/heads\/(?<name>\S+)\tHEAD$/mu.exec(output.toString())?.groups?.['name'];
  if (name === undefined) {
    throw new Error('Udon does not know the base branch. Name it with --base.');
  }
  return name;
}

function openRemoteGit(project: string): Git {
  const known = NETWORK.flatMap((name) => {
    const value = Bun.env[name];
    return value === undefined ? [] : [[name, value] as const];
  });
  return createGit(project, { ...Object.fromEntries(known), LC_ALL: 'C' });
}
