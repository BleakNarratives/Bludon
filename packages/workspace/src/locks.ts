import { Database, SQLiteError } from 'bun:sqlite';
import path from 'node:path';

/** Another Udon can look at this moment if somebody holds a lock. A look takes no longer. */
const LOOK_MS = 100;

export interface Locks {
  /** Holds the session until the lock is disposed or this process dies. Throws when another Udon has it. */
  readonly lockSession: (id: string) => Disposable;
  /** The same for the folder that a session works in. Gives nothing when another session has it. */
  readonly lockFolder: (folder: string) => Disposable | undefined;
  /** Takes one of the places for sessions without a screen. Gives nothing when all are taken. */
  readonly takeBackgroundPlace: (count: number) => Disposable | undefined;
  /** Says if a Udon has the session open now, also this one. */
  readonly isSessionOpen: (id: string) => boolean;
}

export function createLocks(folder: string): Locks {
  return {
    isSessionOpen: (id) => isHeld(path.join(folder, `${id}.lock`)),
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
    takeBackgroundPlace: (count) =>
      Array.from({ length: count }, (...[, index]) => index)
        .values()
        .map((index) => lock(path.join(folder, `background-${index}.lock`), 0))
        .find((held) => held !== undefined),
  };
}

/** Only reads, so that a look never keeps the lock. */
function isHeld(file: string): boolean {
  try {
    using database = new Database(file, { readonly: true });
    database.query('PRAGMA schema_version').get();
    return false;
  } catch (error) {
    // A session that nobody opened yet has no such file, and that is another error.
    return error instanceof SQLiteError && error.code === 'SQLITE_BUSY';
  }
}

/** The system frees an SQLite lock when its process dies, so a crash never leaves a session locked. */
function lock(file: string, waitMs = LOOK_MS): Disposable | undefined {
  const database = new Database(file, { create: true });
  try {
    database.run(`PRAGMA busy_timeout = ${waitMs}`);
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
