import path from 'node:path';

import type { MemoryChange, SharedMemory, SharedMemoryStore } from '@udon/provider-api';

import { Clone } from './clone.ts';
import type { Person } from './clone.ts';
import { send } from './send.ts';
import { isName } from './snapshot.ts';
import { findFile, Viewer } from './view.ts';
import type { View } from './view.ts';

const ID_CHARS = 12;

class GitMemory implements SharedMemoryStore {
  public readonly place: string;
  readonly #clone: Clone;
  readonly #viewer: Viewer;
  /** One change at a time. Git holds other processes apart. */
  #last: Promise<unknown> = Promise.resolve();

  public constructor(clone: Clone, place: string) {
    this.#clone = clone;
    this.#viewer = new Viewer(clone);
    this.place = place;
  }

  public async list(): Promise<readonly string[]> {
    const all = await this.listAll();
    return all
      .filter(({ state, text }) => state !== 'late' && text !== '')
      .map(({ name }) => name)
      .toSorted();
  }

  public async read(name: string): Promise<string> {
    return findFile(await this.#viewer.look(), name)?.text ?? '';
  }

  public async listAll(): Promise<readonly SharedMemory[]> {
    return this.#viewer.listAll();
  }

  public async sync(signal?: AbortSignal): Promise<string> {
    return this.#inTurn(async () => this.#sync(signal));
  }

  public async replace(name: string, change: MemoryChange): Promise<boolean> {
    if (!isName(name)) {
      throw new Error('The name of a memory has only small letters, digits and "-".');
    }
    return this.#inTurn(async () => this.#replace(name, change));
  }

  public async takeBack(name: string, text: string): Promise<boolean> {
    return this.#inTurn(async () => {
      const { waiting } = await this.#viewer.look();
      const own = waiting.get(name);
      const isSame = own !== undefined && (own.mine?.text ?? '') === text;
      return isSame && this.#clone.setWaiting(name, '', own.commit);
    });
  }

  async #inTurn<Result>(work: () => Promise<Result>): Promise<Result> {
    const before = this.#last;
    const { promise, resolve } = Promise.withResolvers<boolean>();
    this.#last = promise;
    await before;
    try {
      return await work();
    } finally {
      resolve(true);
    }
  }

  async #sync(signal?: AbortSignal): Promise<string> {
    return (await this.#fetch(signal)) || this.#sendAll(signal);
  }

  async #fetch(signal?: AbortSignal): Promise<string> {
    await this.#clone.prepare();
    return this.#clone.fetch(signal);
  }

  /** Sends what waits. Gives a reason when something still waits then. */
  async #sendAll(signal?: AbortSignal): Promise<string> {
    const { waiting } = await this.#viewer.look();
    let problem = '';
    for (const [name, { isLate }] of waiting) {
      if (!isLate) {
        const { reason } = await send({ clone: this.#clone, signal, viewer: this.#viewer }, name);
        problem ||= reason;
      }
    }
    return problem;
  }

  async #replace(name: string, change: MemoryChange): Promise<boolean> {
    const problem = await this.#fetch();
    if (problem === '') {
      await this.#sendAll();
    }
    const view = await this.#viewer.look();
    if (!isAsBefore(view, name, change)) {
      return false;
    }
    if (change.before === change.next) {
      return true;
    }
    const old = view.waiting.get(name)?.commit ?? '';
    const commit = await this.#commit(view, name, change.next);
    if (!(await this.#clone.setWaiting(name, commit, old))) {
      return false;
    }
    if (problem !== '' || commit === '') {
      return true;
    }
    const { kind, reason } = await send({ clone: this.#clone, viewer: this.#viewer }, name);
    if (kind === 'late' || kind === 'refused') {
      // The person hears it now, so nothing may go out later.
      await this.#clone.setWaiting(name, old, commit);
    }
    if (kind === 'refused') {
      throw new Error(`${this.place} does not take it: ${reason}`);
    }
    return kind !== 'late';
  }

  /** Gives nothing when the team has this text already, so that nothing has to wait. */
  async #commit({ team, waiting }: View, name: string, next: string): Promise<string> {
    const own = waiting.get(name);
    const blob = next === '' ? '' : await this.#clone.writeBlob(next);
    if (own === undefined || own.isLate) {
      return this.#clone.commit({ blob, name, parent: team });
    }
    return blob === own.seen ? '' : this.#clone.commit({ blob, name, parent: own.parent });
  }
}

/** A file that is no memory, for example a very large one, has no text. It stays too. */
function isAsBefore(view: View, name: string, { before }: MemoryChange): boolean {
  const now = findFile(view, name);
  return now === undefined ? before === '' : now.text !== '' && now.text === before;
}

/**
 * The memories of a team in a git repository that it has already. Each memory is one Markdown file,
 * and each change is one commit with the name of its author.
 */
export function createGitMemory(home: string, address: string, person?: Person): SharedMemoryStore {
  const id = new Bun.CryptoHasher('sha256').update(address).digest('hex').slice(0, ID_CHARS);
  const name = path.basename(address, '.git').replaceAll(/[^\w.-]/gu, '-');
  const folder = path.join(home, 'memory', 'company', `${name}-${id}.git`);
  return new GitMemory(new Clone({ address, folder, person }), address);
}
