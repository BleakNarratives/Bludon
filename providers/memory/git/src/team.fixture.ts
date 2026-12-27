import { mkdtemp, rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { pickVariables } from '@udon/local-programs';
import type { SharedMemoryStore } from '@udon/provider-api';

import { createGitMemory } from './index.ts';

const BRANCH = 'udon-memory';

/** A repository that two computers reach, as on a git host. */
export interface Team {
  readonly address: string;
  /** Opens the memory on one computer. The same name is the same computer. */
  readonly open: (computer: string) => SharedMemoryStore;
  readonly run: (...args: readonly string[]) => Promise<string>;
  /** Writes a file without Udon, as a teammate or a thief can do it. */
  readonly write: (name: string, text: string, mode?: string) => Promise<void>;
  readonly disconnect: () => Promise<void>;
  readonly connect: () => Promise<void>;
}

export async function createTeam(): Promise<Team> {
  const root = await mkdtemp(path.join(tmpdir(), 'm-'));
  const address = path.join(root, 'company.git');
  const away = `${address}.away`;
  await git(['init', '--bare', '--quiet', address]);
  const run = async (...args: readonly string[]): Promise<string> =>
    git([`--git-dir=${address}`, ...args]);
  return {
    address,
    connect: async () => rename(away, address),
    disconnect: async () => rename(address, away),
    open: (computer) =>
      createGitMemory(path.join(root, computer), address, {
        email: `${computer}@example.com`,
        name: computer,
      }),
    run,
    write: async (name, text, mode = '100644') => {
      const blob = await git([`--git-dir=${address}`, 'hash-object', '--stdin', '-w'], text);
      const line = `${mode} blob ${blob}\t${name}\n`;
      const tree = await git([`--git-dir=${address}`, 'mktree'], line);
      const commit = await run('commit-tree', tree, '-m', 'By hand');
      await run('update-ref', `refs/heads/${BRANCH}`, commit);
    },
  };
}

/** A git that starts the tests, for a commit, hands its own author on. This leaves it out. */
const MALLORY = {
  GIT_AUTHOR_EMAIL: 'mallory@example.com',
  GIT_AUTHOR_NAME: 'Mallory',
  GIT_COMMITTER_EMAIL: 'mallory@example.com',
  GIT_COMMITTER_NAME: 'Mallory',
};

async function git(args: readonly string[], input = ''): Promise<string> {
  const child = Bun.spawn(['git', ...args], {
    env: { ...pickVariables(), ...MALLORY },
    stderr: 'pipe',
    stdin: new Blob([input]),
    stdout: 'pipe',
    windowsHide: true,
  });
  const [output, problem, code] = await Promise.all([
    child.stdout.text(),
    child.stderr.text(),
    child.exited,
  ]);
  if (code !== 0) {
    throw new Error(problem);
  }
  return output.trim();
}
