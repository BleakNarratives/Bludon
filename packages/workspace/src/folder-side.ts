import { lstat } from 'node:fs/promises';
import path from 'node:path';

import { readLine } from './git.ts';
import type { Git } from './git.ts';
import type { Side } from './side.ts';

const REFUSED = 128;

/** The folder of the developer. Its files are in the same repository as the record. */
export function openFolder(folder: string, git: Git): Side {
  return {
    name: 'folder',
    read: async () => {
      // A file that cannot be read keeps its last known content.
      await git(['add', '-A', '--ignore-errors'], { answers: [0, 1] });
      return readLine(git(['write-tree']));
    },
    write: async ({ from, newPlaces, to }) => {
      const places: string[] = [];
      for (const place of newPlaces) {
        if (await isTaken(folder, place, git)) {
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
