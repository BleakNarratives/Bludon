import type { SharedMemory } from '@udon/provider-api';

import type { Clone } from './clone.ts';
import { readSnapshot, readWriters } from './snapshot.ts';
import type { Snapshot, StoredFile, Written } from './snapshot.ts';

/** Where a change of this person stands. */
export interface Waiting {
  readonly commit: string;
  readonly parent: string;
  /** The hash of what the person saw. Empty when there was nothing. */
  readonly seen: string;
  /** What they want. Nothing when the memory has to go. */
  readonly mine: StoredFile | undefined;
  /** A teammate changed the same memory first. */
  readonly isLate: boolean;
}

export interface View {
  /** The newest commit of the team. Empty when there is none. */
  readonly team: string;
  readonly files: Snapshot;
  /** Only what the team does not have. */
  readonly waiting: ReadonlyMap<string, Waiting>;
}

/** Reads the copy on this computer. A commit never changes, so nobody reads it twice. */
export class Viewer {
  readonly #clone: Clone;
  readonly #snapshots = new Map<string, Promise<Snapshot>>();
  readonly #writers = new Map<string, Promise<ReadonlyMap<string, Written>>>();

  public constructor(clone: Clone) {
    this.#clone = clone;
  }

  public async look(): Promise<View> {
    await this.#clone.prepare();
    const refs = await this.#clone.readRefs();
    const files = await this.#readFiles(refs.team);
    const waiting = new Map<string, Waiting>();
    for (const [name, commit] of refs.waiting) {
      const parent = await this.#clone.findParent(commit);
      const before = await this.#readFiles(parent);
      const after = await this.#readFiles(commit);
      const mine = after.get(name);
      const now = files.get(name)?.hash ?? '';
      const seen = before.get(name)?.hash ?? '';
      if ((mine?.hash ?? '') === now) {
        // The answer of the server got lost, or a teammate wrote the same.
        await this.#clone.setWaiting(name, '', commit);
      } else {
        waiting.set(name, { commit, isLate: seen !== now, mine, parent, seen });
      }
    }
    return { files, team: refs.team, waiting };
  }

  public async listAll(): Promise<readonly SharedMemory[]> {
    const { files, team, waiting } = await this.look();
    const writers = await this.#readWriters(team);
    const shared = [...files]
      .filter(([name, { text }]) => text !== '' && waiting.get(name)?.isLate !== false)
      .map(([name, { text }]) => describe(name, 'shared', { text, written: writers.get(name) }));
    const own: SharedMemory[] = [];
    for (const [name, { commit, isLate, mine }] of waiting) {
      const found = await this.#readWriters(commit);
      const text = mine?.text ?? '';
      own.push(describe(name, isLate ? 'late' : 'waits', { text, written: found.get(name) }));
    }
    return [...shared, ...own].toSorted((one, other) => one.name.localeCompare(other.name, 'en'));
  }

  async #readFiles(commit: string): Promise<Snapshot> {
    return keep(this.#snapshots, commit, async () => readSnapshot(this.#clone.folder, commit));
  }

  async #readWriters(commit: string): Promise<ReadonlyMap<string, Written>> {
    return keep(this.#writers, commit, async () => readWriters(this.#clone.folder, commit));
  }
}

/** What this person sees: their own change until the team has it, else the text of the team. */
export function findFile({ files, waiting }: View, name: string): StoredFile | undefined {
  const own = waiting.get(name);
  return own?.isLate === false ? own.mine : files.get(name);
}

function describe(
  name: string,
  state: SharedMemory['state'],
  { text, written }: { readonly text: string; readonly written: Written | undefined },
): SharedMemory {
  return { author: '', writtenAt: 0, ...written, name, state, text };
}

/** Keeps the answer. One that failed is asked again. */
async function keep<Value>(
  known: Map<string, Promise<Value>>,
  key: string,
  read: () => Promise<Value>,
): Promise<Value> {
  const asked = known.get(key) ?? read();
  known.set(key, asked);
  try {
    return await asked;
  } catch (error) {
    known.delete(key);
    throw error;
  }
}
