import { Database } from 'bun:sqlite';
import path from 'node:path';

export interface Locks {
  /** Holds the session until the lock is disposed or this process dies. Throws when another Udon has it. */
  readonly lockSession: (id: string) => Disposable;
  /** The same for the folder that a session works in. Gives nothing when another session has it. */
  readonly lockFolder: (folder: string) => Disposable | undefined;
}

export function createLocks(folder: string): Locks {
  return {
    lockFolder: (place) => {
      const name = new Bun.CryptoHasher('sha256').update(place).digest('hex');
      return lock(path.join(folder, `folder-${name}.lock`));
    },
    lockSession: (id) => {
      const held = lock(path.join(folder, `${id}.lock`));
      if (held === undefined) {
        throw new Error('Another Udon has this session open.');
      }
      return held;
    },
  };
}

/** The system frees an SQLite lock when its process dies, so a crash never leaves a session locked. */
function lock(file: string): Disposable | undefined {
  const database = new Database(file, { create: true });
  try {
    database.run('BEGIN EXCLUSIVE');
  } catch {
    database.close();
    return undefined;
  }
  return {
    [Symbol.dispose]: () => {
      database.close();
    },
  };
}
