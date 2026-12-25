import { Database, SQLiteError } from 'bun:sqlite';
import path from 'node:path';

/** Another Udon can look at this moment if somebody holds a lock. A look takes no longer. */
const LOOK_MS = 100;
const RETRY_MS = 50;
/** A sandbox can take some time to stop. */
const LIMIT_MS = 20_000;

export interface Locks {
  /** Holds the session until the lock is disposed or this process dies. Throws when another Udon has it. */
  readonly lockSession: (id: string) => Disposable;
  /** The same for the folder that a session works in. Gives nothing when another session has it. */
  readonly lockFolder: (folder: string) => Disposable | undefined;
  /** Takes one of the places for sessions without a screen. Gives nothing when all are taken. */
  readonly takeBackgroundPlace: (count: number) => Disposable | undefined;
  /** Says to others that the holder of a session or a folder gives it back soon. */
  readonly noteClosing: (name: string) => Disposable | undefined;
  readonly isClosing: (name: string) => boolean;
  /** Says if a Udon has the session open now, also this one. */
  readonly isSessionOpen: (id: string) => boolean;
}

export function createLocks(folder: string): Locks {
  const findClosing = (name: string): string => path.join(folder, `closing-${hash(name)}.lock`);
  return {
    isClosing: (name) => isHeld(findClosing(name)),
    isSessionOpen: (id) => isHeld(path.join(folder, `${id}.lock`)),
    lockFolder: (place) => lock(path.join(folder, `folder-${hash(place)}.lock`)),
    lockSession: (id) => {
      const held = lock(path.join(folder, `${id}.lock`));
      if (held === undefined) {
        throw new Error('Another Udon has this session open.');
      }
      return held;
    },
    noteClosing: (name) => lock(findClosing(name)),
    takeBackgroundPlace: (count) =>
      Array.from({ length: count }, (...[, index]) => index)
        .values()
        .map((index) => lock(path.join(folder, `background-${index}.lock`), 0))
        .find((held) => held !== undefined),
  };
}

function hash(name: string): string {
  return new Bun.CryptoHasher('sha256').update(name).digest('hex');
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

/** The session and the folder that one process has. The next one waits for them while this one closes. */
export class Holds implements Disposable {
  readonly #locks: Locks;
  readonly #names: string[] = [];
  readonly #closing = new DisposableStack();
  readonly #held = new DisposableStack();

  public constructor(locks: Locks) {
    this.#locks = locks;
  }

  /** Throws when another Udon has the session. */
  public async takeSession(id: string): Promise<void> {
    await this.#waitFor(id);
    this.#held.use(this.#locks.lockSession(id));
    this.#names.push(id);
  }

  /** Gives false when another session has the folder. */
  public async takeFolder(folder: string): Promise<boolean> {
    await this.#waitFor(folder);
    const held = this.#locks.lockFolder(folder);
    if (held === undefined) {
      return false;
    }
    this.#held.use(held);
    this.#names.push(folder);
    return true;
  }

  /** Tells the others that all of this is free in a moment. */
  public noteClosing(): void {
    for (const name of this.#names) {
      this.#closing.use(this.#locks.noteClosing(name));
    }
  }

  public [Symbol.dispose](): void {
    this.#held.dispose();
    this.#closing.dispose();
  }

  async #waitFor(name: string): Promise<void> {
    const deadline = performance.now() + LIMIT_MS;
    while (this.#locks.isClosing(name) && performance.now() < deadline) {
      await Bun.sleep(RETRY_MS);
    }
  }
}
