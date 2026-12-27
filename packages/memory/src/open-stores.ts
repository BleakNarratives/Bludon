import path from 'node:path';

import type { MemoryStore, SharedMemoryStore } from '@udon/provider-api';

import { MemoryFolder } from './memory-folder.ts';

const ID_CHARS = 12;

export interface MemoryStores {
  /** What a team shares. Missing when the developer named no place for it. */
  readonly company?: SharedMemoryStore | undefined;
  /** About the developer, for every project. */
  readonly personal: MemoryStore;
  /** About one project. */
  readonly project: MemoryStore;
}

/**
 * The one place that knows where the memories are. They stay out of the project, because everybody
 * who sees a repository can read what is in it. The personal ones and those of a project never leave
 * this computer. Only `company` does, and the caller brings its store.
 */
export function openStores(
  home: string,
  project: string,
  company?: SharedMemoryStore,
): MemoryStores {
  const top = path.join(home, 'memory');
  return {
    company,
    personal: new MemoryFolder(path.join(top, 'personal')),
    project: new MemoryFolder(path.join(top, 'projects', nameProject(project))),
  };
}

/** A person can find the folder by its name, and two projects with the same name stay apart. */
function nameProject(project: string): string {
  const id = new Bun.CryptoHasher('sha256').update(project).digest('hex').slice(0, ID_CHARS);
  return `${path.basename(project).replaceAll(/[^\w.-]/gu, '-')}-${id}`;
}
