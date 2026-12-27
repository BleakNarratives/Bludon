import { NONE, readConfig } from '@udon/config';
import type { Config } from '@udon/config';
import { createGitMemory } from '@udon/memory-git';
import type { SharedMemoryStore } from '@udon/provider-api';
import { forgetMemory, listMemories } from '@udon/session';
import type { Backend } from '@udon/tui';

/**
 * The memory that the company of the developer shares. Only their own file can name it, never the one
 * of a project: a repository from a stranger could else send memories to its author.
 */
export function findCompanyMemory(
  home: string,
  { 'company-memory': address, memory }: Pick<Config, 'company-memory' | 'memory'>,
): SharedMemoryStore | undefined {
  return address === undefined || memory === NONE ? undefined : createGitMemory(home, address);
}

/** The list of the memories. The developer can change their file while the screen is open. */
export function createMemoryBackend(
  home: string,
  repo: string,
): Pick<Backend, 'forgetMemory' | 'listMemories' | 'syncMemories'> {
  const open = async (): Promise<SharedMemoryStore | undefined> =>
    findCompanyMemory(home, await readConfig(home));
  return {
    forgetMemory: async (memory) => forgetMemory(home, repo, { company: await open(), memory }),
    listMemories: async () => listMemories(home, repo, await open()),
    syncMemories: async () => {
      const company = await open();
      return company?.sync();
    },
  };
}
