import { mkdtemp, realpath, rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { createDesk } from './desk.fixture.ts';
import type { Desk } from './desk.fixture.ts';

const BRANCH = 'refs/heads/udon-memory';

/** A real git repository that a team shares, on this computer. */
export interface Company {
  readonly address: string;
  /** Gives a person a computer that knows the memory of the company. */
  readonly hire: (name: string) => Promise<Desk>;
  /** The files that the team has. */
  readonly list: () => Promise<readonly string[]>;
  /** Mallory writes a file past Udon. */
  readonly write: (file: string, text: string) => Promise<void>;
  readonly disconnect: () => Promise<void>;
  readonly connect: () => Promise<void>;
}

export async function createCompany(): Promise<Company> {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'c-')));
  const address = path.join(root, 'company.git');
  const away = `${address}.away`;
  await git(['init', '--bare', '--quiet', address]);
  const ask = async (args: readonly string[], input?: string): Promise<string> =>
    git([`--git-dir=${address}`, ...args], input);
  return {
    address,
    connect: async () => rename(away, address),
    disconnect: async () => rename(address, away),
    hire: async (name) => {
      const desk = await createDesk();
      await Bun.write(path.join(desk.home, 'config.yaml'), `company-memory: ${address}\n`);
      const person = `[user]\n  name = ${name}\n  email = ${name.toLowerCase()}@example.com\n`;
      await Bun.write(path.join(path.dirname(desk.home), '.gitconfig'), person);
      return desk;
    },
    list: async () => {
      const refs = await ask(['for-each-ref', BRANCH]);
      const files = refs === '' ? '' : await ask(['ls-tree', '--name-only', BRANCH]);
      return files.split('\n').filter((file) => file !== '');
    },
    write: async (file, text) => {
      const blob = await ask(['hash-object', '--stdin', '-w'], text);
      const tree = await ask(['mktree'], `100644 blob ${blob}\t${file}\n`);
      await ask(['update-ref', BRANCH, await ask(['commit-tree', tree, '-m', 'By hand'])]);
    },
  };
}

async function git(args: readonly string[], input = ''): Promise<string> {
  const child = Bun.spawn(['git', ...args], {
    env: {
      GIT_AUTHOR_EMAIL: 'mallory@example.com',
      GIT_AUTHOR_NAME: 'Mallory',
      GIT_COMMITTER_EMAIL: 'mallory@example.com',
      GIT_COMMITTER_NAME: 'Mallory',
      PATH: Bun.env['PATH'],
    },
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
