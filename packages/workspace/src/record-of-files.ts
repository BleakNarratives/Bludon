import { appendFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';

import { createGit, openGit, PRIVATE_ATTRIBUTES, PRIVATE_SETTINGS, readLine } from './git.ts';
import type { Git } from './git.ts';
import { openTrees } from './trees.ts';
import type { Trees } from './trees.ts';

const NO_REPOSITORY = 128;

export interface FileRecord {
  readonly git: Git;
  readonly trees: Trees;
  /** The tree without files. */
  readonly empty: string;
}

export async function openFileRecord(repository: string, folder: string): Promise<FileRecord> {
  const git = await openRepository(repository, folder);
  const trees = await openTrees(git, repository);
  return { empty: await trees.createEmpty(), git, trees };
}

/**
 * Opens the repository that holds the files of one job, and creates it the first time.
 * It is apart from the `.git` of the developer, which stays as it is. It only borrows the content
 * that is already there, so a file that nobody changed costs nothing.
 */
async function openRepository(repository: string, folder: string): Promise<Git> {
  const git = openGit(repository, folder);
  // Only one Udon has the job, so a lock that is still here comes from a crash.
  await rm(path.join(repository, 'index.lock'), { force: true });
  await rm(path.join(repository, 'edit-index.lock'), { force: true });
  const own = openOwnGit(folder);
  const information = path.join(repository, 'info');
  if (await Bun.file(path.join(repository, 'ready')).exists()) {
    await copyPrivateRules(own, information, folder);
    return git;
  }
  await rm(repository, { force: true, recursive: true });
  await mkdir(repository, { mode: 0o700, recursive: true });
  await git(['init', '-q']);
  await appendFile(path.join(repository, 'config'), PRIVATE_SETTINGS);
  await Bun.write(path.join(information, 'attributes'), PRIVATE_ATTRIBUTES);
  await copyPrivateRules(own, information, folder);
  await borrowFiles({ folder, git, own, repository });
  await Bun.write(path.join(repository, 'ready'), '');
  return git;
}

/** The repository of the developer. */
export function openOwnGit(folder: string): Git {
  return createGit(folder, {
    // The agent can write each file of the project. None of them may run here as a hook, or make
    // Git take the project folder itself for a repository. Git must also start no program that stays.
    GIT_CONFIG_COUNT: '3',
    GIT_CONFIG_KEY_0: 'core.fsmonitor',
    GIT_CONFIG_KEY_1: 'core.hooksPath',
    GIT_CONFIG_KEY_2: 'safe.bareRepository',
    GIT_CONFIG_VALUE_0: 'false',
    GIT_CONFIG_VALUE_1: '/dev/null',
    GIT_CONFIG_VALUE_2: 'explicit',
    LC_ALL: 'C',
  });
}

async function ask(own: Git, args: readonly string[]): Promise<string> {
  return readLine(own(args, { answers: [0, 1, NO_REPOSITORY] }));
}

/** Rules that are only on this computer. The developer can change them at any time. */
async function copyPrivateRules(own: Git, information: string, folder: string): Promise<void> {
  const files = [
    await ask(own, ['config', '--type=path', '--get', 'core.excludesFile']),
    await ask(own, ['rev-parse', '--git-path', 'info/exclude']),
  ];
  const rules: string[] = [];
  for (const name of files.filter(Boolean)) {
    const file = Bun.file(path.resolve(folder, name));
    if (await file.exists()) {
      rules.push(await file.text());
    }
  }
  await Bun.write(path.join(information, 'exclude'), `${rules.join('\n')}\n`);
}

async function borrowFiles(options: {
  readonly folder: string;
  readonly git: Git;
  readonly own: Git;
  readonly repository: string;
}): Promise<void> {
  const { folder, git, own, repository } = options;
  const objects = await ask(own, ['rev-parse', '--git-path', 'objects']);
  if (objects === '') {
    return;
  }
  await Bun.write(
    path.join(repository, 'objects/info/alternates'),
    `${path.resolve(folder, objects)}\n`,
  );
  // Git tracks some files although an ignore rule names them. A fresh look would leave them out.
  const { output } = await own(['ls-files', '-z']);
  await git(['update-index', '--add', '--remove', '-z', '--stdin'], { input: output });
}
