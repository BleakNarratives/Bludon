import path from 'node:path';

import type { MemoryStore } from '@udon/provider-api';

import { MemoryFolder } from './memory-folder.ts';

const ID_CHARS = 12;

export interface MemoryStores {
  /** About the developer, for every project. */
  readonly personal: MemoryStore;
  /** About one project. */
  readonly project: MemoryStore;
}

/**
 * The one place that knows where the memories are. A store in the cloud takes its place here. They
 * stay out of the project, because everybody who sees a repository can read what is in it.
 */
export function openStores(home: string, project: string): MemoryStores {
  const top = path.join(home, 'memory');
  return {
    personal: new MemoryFolder(path.join(top, 'personal')),
    project: new MemoryFolder(path.join(top, 'projects', nameProject(project))),
  };
}

/** A person can find the folder by its name, and two projects with the same name stay apart. */
function nameProject(project: string): string {
  const id = new Bun.CryptoHasher('sha256').update(project).digest('hex').slice(0, ID_CHARS);
  return `${path.basename(project).replaceAll(/[^\w.-]/gu, '-')}-${id}`;
}
