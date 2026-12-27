import { openStores, readMemory } from '@udon/memory';
import type { MemoryText } from '@udon/memory';
import type { MemoryStore } from '@udon/provider-api';
import { findProject } from '@udon/workspace';

/** One thing that Udon remembers. */
export interface KnownMemory extends MemoryText {
  readonly name: string;
  /** `personal` is about the developer, in every project. */
  readonly scope: 'personal' | 'project';
  /** The whole file. */
  readonly text: string;
}

/** All memories that a session in this folder gets. */
export async function listMemories(home: string, repo: string): Promise<readonly KnownMemory[]> {
  const stores = openStores(home, await findProject(repo));
  const found = await Promise.all([
    listStore(stores.project, 'project'),
    listStore(stores.personal, 'personal'),
  ]);
  return found.flat();
}

/** Gives false when the memory changed since the developer read it, and then it stays. */
export async function forgetMemory(
  home: string,
  repo: string,
  { name, scope, text }: Pick<KnownMemory, 'name' | 'scope' | 'text'>,
): Promise<boolean> {
  const stores = openStores(home, await findProject(repo));
  return stores[scope].replace(name, { before: text, next: '' });
}

export async function listStore(
  store: MemoryStore,
  scope: KnownMemory['scope'],
): Promise<readonly KnownMemory[]> {
  const names = await store.list();
  const all = await Promise.all(
    names.map(async (name): Promise<KnownMemory> => {
      const text = await store.read(name);
      const { details, fact } = readMemory(text);
      return { details, fact, name, scope, text };
    }),
  );
  return all.filter(({ fact }) => fact !== '');
}
