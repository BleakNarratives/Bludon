import { lstat } from 'node:fs/promises';
import path from 'node:path';

import { readLine } from './git.ts';
import type { Git } from './git.ts';
import type { Privacy } from './privacy.ts';
import type { Side } from './side.ts';
import { splitFields } from './trees.ts';

const REFUSED = 128;

/** The folder of the developer. Its files are in the same repository as the record. */
export function openFolder(folder: string, git: Git, privacy: Privacy): Side {
  return {
    mayLinkOutside: true,
    name: 'folder',
    read: async (known) => {
      // A file that cannot be read keeps its last known content.
      await git(['add', '-u', '--ignore-errors'], { answers: [0, 1] });
      const { output } = await git(['ls-files', '--others', '--exclude-standard', '-z']);
      // A name with a slash at the end is a repository inside this one.
      const names = splitFields(output.toString()).filter((name) => !name.endsWith('/'));
      const secret = await privacy.pickPrivate(names);
      await addFiles(
        names.filter((name) => !secret.has(name)),
        git,
      );
      const tree = await readLine(git(['write-tree']));
      if (tree !== known) {
        await privacy.learn(known, tree);
      }
      return tree;
    },
    write: async ({ from, newPlaces, to }) => {
      const secret = await privacy.pickPrivate(newPlaces);
      const places: string[] = [];
      for (const place of newPlaces) {
        if (secret.has(place) || (await isTaken(folder, place, git))) {
          places.push(place);
        }
      }
      if (places.length > 0) {
        return { kind: 'in-the-way', places };
      }
      const { exitCode } = await git(['read-tree', '-m', '-u', from, to], {
        answers: [0, REFUSED],
      });
      return { kind: exitCode === 0 ? 'written' : 'changed' };
    },
  };
}

async function addFiles(names: readonly string[], git: Git): Promise<void> {
  if (names.length === 0) {
    return;
  }
  const input = names.map((name) => `${name}\0`).join('');
  const { exitCode } = await git(
    ['update-index', '--add', '--remove', '--replace', '-z', '--stdin'],
    {
      answers: [0, REFUSED],
      input,
    },
  );
  if (exitCode === REFUSED) {
    // One file cannot be read. This way is slower and goes on with the others.
    await git(['add', '--ignore-errors', '--pathspec-from-file=-', '--pathspec-file-nul'], {
      answers: [0, 1, REFUSED],
      input,
    });
  }
}

async function isTaken(folder: string, place: string, git: Git): Promise<boolean> {
  try {
    const found = await lstat(path.join(folder, place.replace(/\/$/u, '')));
    if (!found.isDirectory()) {
      return true;
    }
  } catch {
    // Nothing is there, or a parent is a file. The parent is a place of its own.
    return false;
  }
  if (place.endsWith('/')) {
    return false;
  }
  const { output } = await git(['ls-files', '--others', '-z', '--', place]);
  return output.length > 0;
}
