import { chmod, rm } from 'node:fs/promises';
import path from 'node:path';

/** Only the developer can read it. */
const PRIVATE = 0o600;

/** The key of an account, in the home folder of Udon. */
export interface KeyFile {
  readonly exists: () => Promise<boolean>;
  readonly read: () => Promise<string>;
  readonly save: (key: string) => Promise<void>;
  readonly delete: () => Promise<void>;
}

export function createKeyFile(home: string, name: string): KeyFile {
  const file = path.join(home, `${name}.key`);
  return {
    delete: async () => rm(file, { force: true }),
    exists: async () => Bun.file(file).exists(),
    read: async () => {
      const key = await Bun.file(file).text();
      return key.trim();
    },
    save: async (key) => {
      await Bun.write(file, key, { mode: PRIVATE });
      // The mode counts only for a new file.
      await chmod(file, PRIVATE);
    },
  };
}
