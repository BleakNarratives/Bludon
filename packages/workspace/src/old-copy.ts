import { exists } from 'node:fs/promises';
import path from 'node:path';

import { prepareDelivery } from './delivery.ts';
import type { Delivery } from './delivery.ts';
import { openFolder } from './folder-side.ts';
import type { Git } from './git.ts';
import { readLine } from './git.ts';
import { hasOtherCommits, isRecord, readTree } from './old-sandbox.ts';
import type { OldPlace } from './old-sandbox.ts';
import { Privacy } from './privacy.ts';
import { loadQuestions } from './questions.ts';
import { openFileRecord, openOwnGit } from './record-of-files.ts';
import { splitFields } from './trees.ts';

const LINKED = '160000 ';

/** A file waits for the developer in this job. */
export async function hasOpenQuestions(state: string): Promise<boolean> {
  const questions = await loadQuestions(path.join(state, 'questions.json'));
  return questions.length > 0;
}

/** Finds what the project does not have yet of a copy that has no sandbox. */
export async function prepareCopyDelivery(
  { folder, state }: OldPlace,
  project: string,
): Promise<Delivery> {
  const files = await openFileRecord(state, folder);
  const known = await readTree(files.git, 'refs/udon/folder');
  const privacy = await new Privacy(state, files.trees).load();
  const copy = await openFolder(folder, files.git, privacy).read(known);
  return prepareDelivery({
    ...files,
    // Nobody else uses the record, because the session is locked.
    engine: { inOrder: async (work) => work() },
    privacy,
    project,
    readCopy: () => copy,
    state,
  });
}

/** Says if a copy holds work that its project does not have. An unclear answer is a yes. */
export async function hasCopyWork(place: OldPlace, project: string): Promise<boolean> {
  const { folder, state } = place;
  if ((await hasOpenQuestions(state)) || !(await isRecord(state))) {
    return true;
  }
  const { git } = await openFileRecord(state, folder);
  const known = await readTree(git, 'refs/udon/folder');
  if (known === '' || (await hasInnerRepository(folder, git))) {
    return true;
  }
  const { apart, files } = await prepareCopyDelivery(place, project);
  return apart.length + files.length > 0 || hasOwnCommits(folder, project);
}

/** Udon does not look into a repository inside the project, so it cannot say what is in there. */
async function hasInnerRepository(folder: string, git: Git): Promise<boolean> {
  const [others, listed] = await Promise.all([
    git(['ls-files', '--others', '--exclude-standard', '-z']),
    git(['ls-files', '--stage', '-z']),
  ]);
  const linked = splitFields(listed.output.toString())
    .filter((line) => line.startsWith(LINKED))
    .map((line) => line.slice(line.indexOf('\t') + 1));
  const found = await Promise.all(
    linked.map(async (name) => exists(path.join(folder, name, '.git'))),
  );
  // A name with a slash at the end is a repository inside this one.
  return (
    found.includes(true) || splitFields(others.output.toString()).some((name) => name.endsWith('/'))
  );
}

/** Each branch, tag and stash of the copy has to be in the project too. */
async function hasOwnCommits(folder: string, project: string): Promise<boolean> {
  if (!(await exists(path.join(folder, '.git')))) {
    return false;
  }
  const own = openOwnGit(folder);
  const [references, head] = await Promise.all([
    readLine(own(['for-each-ref', '--format=%(objectname)'])),
    readLine(own(['rev-parse', '--quiet', '--verify', 'HEAD'], { answers: [0, 1] })),
  ]);
  return hasOtherCommits(`${references}\n${head}`, project);
}
