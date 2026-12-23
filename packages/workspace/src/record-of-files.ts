import { appendFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';

import { createGit, openGit, PRIVATE_ATTRIBUTES, PRIVATE_SETTINGS, readLine } from './git.ts';
import type { Git } from './git.ts';

const NO_REPOSITORY = 128;

/**
 * Opens the repository that holds the files of one job, and creates it the first time.
 * It is apart from the `.git` of the developer, which stays as it is. It only borrows the content
 * that is already there, so a file that nobody changed costs nothing.
 */
export async function openFileRecord(repository: string, folder: string): Promise<Git> {
  const git = openGit(repository, folder);
  // Only one Udon has the job, so a lock that is still here comes from a crash.
  await rm(path.join(repository, 'index.lock'), { force: true });
  await rm(path.join(repository, 'edit-index.lock'), { force: true });
  if (await Bun.file(path.join(repository, 'ready')).exists()) {
    return git;
  }
  await rm(repository, { force: true, recursive: true });
  await mkdir(repository, { mode: 0o700, recursive: true });
  await git(['init', '-q']);
  await appendFile(path.join(repository, 'config'), PRIVATE_SETTINGS);
  const information = path.join(repository, 'info');
  await Bun.write(path.join(information, 'attributes'), PRIVATE_ATTRIBUTES);
  await learnFromOwnRepository(git, information, folder);
  await Bun.write(path.join(repository, 'ready'), '');
  return git;
}

async function learnFromOwnRepository(
  git: Git,
  information: string,
  folder: string,
): Promise<void> {
  const own = createGit(folder, { LC_ALL: 'C' });
  const ask = async (...args: readonly string[]): Promise<string> =>
    readLine(own(args, { answers: [0, NO_REPOSITORY] }));
  const objects = await ask('rev-parse', '--git-path', 'objects');
  if (objects === '') {
    return;
  }
  await mkdir(path.join(information, '..', 'objects', 'info'), { recursive: true });
  await Bun.write(
    path.join(information, '..', 'objects', 'info', 'alternates'),
    `${path.resolve(folder, objects)}\n`,
  );
  const exclude = Bun.file(
    path.resolve(folder, await ask('rev-parse', '--git-path', 'info/exclude')),
  );
  if (await exclude.exists()) {
    await appendFile(path.join(information, 'exclude'), `\n${await exclude.text()}`);
  }
  // Git tracks some files although an ignore rule names them. A fresh look would leave them out.
  const { output } = await own(['ls-files', '-z']);
  await git(['update-index', '--add', '--remove', '-z', '--stdin'], { input: output });
}
