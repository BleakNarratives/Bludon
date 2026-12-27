import { chmod, mkdir } from 'node:fs/promises';
import path from 'node:path';

import { openRecord } from '@udon/workspace';

import { createDesk } from './desk.fixture.ts';
import type { Desk } from './desk.fixture.ts';
import { writeRecipe } from './recipe.fixture.ts';

/** A project with a remote on this computer, and a developer who allowed its recipe. */
export interface ProofDesk extends Desk {
  /** Commits all files, and gives the commit. */
  readonly commit: () => Promise<string>;
  readonly git: (...args: readonly string[]) => Promise<string>;
  /** Runs git in the repository that stands for the one on GitHub. */
  readonly gitThere: (...args: readonly string[]) => Promise<string>;
}

export async function createProofDesk(recipe: string): Promise<ProofDesk> {
  const desk = await createDesk();
  const root = path.dirname(desk.repo);
  const remote = path.join(root, 'team/project.git');
  const git: ProofDesk['git'] = async (...args) => runGit(desk.repo, args);
  const commit = async (): Promise<string> => {
    await git('add', '--all');
    await git('commit', '--quiet', '--message=Work');
    return git('rev-parse', 'HEAD');
  };
  await mkdir(remote, { recursive: true });
  await runGit(remote, ['init', '--quiet', '--bare', '--initial-branch=main']);
  await connect(root);
  await git('init', '--quiet', '--initial-branch=main');
  await git('remote', 'add', 'origin', 'git@github.com:team/project.git');
  await writeRecipe(desk, recipe);
  await commit();
  await runGit(desk.repo, ['push', '--quiet', remote, 'main']);
  await git('checkout', '--quiet', '-b', 'work');
  using record = await openRecord(desk.home);
  record.trust(desk.repo, []);
  return { ...desk, commit, git, gitThere: async (...args) => runGit(remote, args) };
}

/** Git reaches github.com with ssh. Here, ssh is a script that starts the other git at once. */
async function connect(root: string): Promise<void> {
  const file = path.join(root, 'ssh.sh');
  await Bun.write(file, `#!/bin/sh\n[ "$1" = -G ] && exit 1\ncd '${root}' && eval "$2"\n`);
  await chmod(file, 0o755);
  await Bun.write(path.join(root, '.gitconfig'), `[core]\n  sshCommand = ${file}\n`);
}

async function runGit(folder: string, args: readonly string[]): Promise<string> {
  const person = ['-c', 'user.name=Dev', '-c', 'user.email=dev@example.com'];
  const child = Bun.spawn(['git', ...person, ...args], {
    cwd: folder,
    env: { ...Bun.env, GIT_CONFIG_GLOBAL: '/dev/null' },
    windowsHide: true,
  });
  const [output, exitCode] = await Promise.all([child.stdout.text(), child.exited]);
  if (exitCode !== 0) {
    throw new Error(`git ${args[0]} failed`);
  }
  return output.trim();
}
