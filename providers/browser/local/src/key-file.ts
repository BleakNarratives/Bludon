import { chmod, rm } from 'node:fs/promises';
import path from 'node:path';

/** Only the developer can read it. */
const PRIVATE = 0o600;

/** The key of one service, in the home of Udon. */
export interface KeyFile {
  readonly exists: () => Promise<boolean>;
  readonly read: () => Promise<string>;
  readonly write: (key: string) => Promise<void>;
  readonly remove: () => Promise<void>;
}

export function createKeyFile(home: string, name: string): KeyFile {
  const file = path.join(home, `${name}.key`);
  const exists = async (): Promise<boolean> => Bun.file(file).exists();
  return {
    exists,
    read: async () => {
      if (!(await exists())) {
        throw new Error(
          `Udon has no key for ${name}. The developer saves one with: udon login ${name}`,
        );
      }
      const key = await Bun.file(file).text();
      return key.trim();
    },
    remove: async () => {
      await rm(file, { force: true });
    },
    write: async (key) => {
      await Bun.write(file, key, { mode: PRIVATE });
      // The mode counts only for a new file.
      await chmod(file, PRIVATE);
    },
  };
}
