import type { Entries, FileChange } from './trees.ts';

/** What happened when Udon wanted to write to a folder. */
export type WriteResult =
  | { readonly kind: 'changed' }
  | { readonly kind: 'in-the-way'; readonly places: readonly string[] }
  | { readonly kind: 'written' };

export interface WriteRequest {
  /** The tree that the folder must have now. */
  readonly from: string;
  readonly to: string;
  /** Where something new comes. A folder ends with a slash. */
  readonly newPlaces: readonly string[];
}

/** A folder that holds the files of the job. */
export interface Side {
  readonly name: string;
  /** Only the developer may add a link that leads out of the project, or delete many files at once. */
  readonly isDeveloper: boolean;
  /** Reads the folder and gives its tree. `known` is the tree that it had the last time. */
  readonly read: (known: string) => Promise<string>;
  /**
   * Changes the folder from one tree to the other. It writes nothing when the folder is not at
   * `from` any more, or when something that git ignores is at a new place.
   */
  readonly write: (request: WriteRequest) => Promise<WriteResult>;
}

/** Gives the new files, and the folders that the tree does not have yet. */
export function findNewPlaces(changes: readonly FileChange[], files: Entries): readonly string[] {
  const known = new Set([...files.keys()].flatMap((name) => listParents(name)));
  const places = new Set<string>();
  for (const { path: name } of changes.filter(({ before }) => before === null)) {
    places.add(name);
    for (const parent of listParents(name)) {
      if (!known.has(parent) && !files.has(parent.slice(0, -1))) {
        places.add(parent);
      }
    }
  }
  return [...places];
}

export function isAt(name: string, place: string): boolean {
  return name === place || (place.endsWith('/') && name.startsWith(place));
}

function listParents(name: string): readonly string[] {
  return Array.from(name.matchAll(/\//gu), ({ index }) => name.slice(0, index + 1));
}
