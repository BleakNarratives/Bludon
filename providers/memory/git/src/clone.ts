import { mkdir, mkdtemp, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';

import { askGit, findSsh, runGit } from './run-git.ts';
import { toFile } from './snapshot.ts';

/** A branch of its own, so a team can also take a repository that it has already. */
const BRANCH = 'refs/heads/udon-memory';
/** What the team had when Udon asked the last time. */
const TEAM = 'refs/udon/team';
/** One commit for each change that the team does not have. */
const WAITING = 'refs/udon/waiting/';
/** Other people on this computer cannot read a memory. */
const PRIVATE = 0o700;

export interface Person {
  readonly email: string;
  readonly name: string;
}

export interface CloneOptions {
  readonly address: string;
  readonly folder: string;
  /** Who writes. Missing takes the name that git knows. */
  readonly person?: Person | undefined;
}

export interface Refs {
  /** The newest commit of the team. Empty when there is none. */
  readonly team: string;
  readonly waiting: ReadonlyMap<string, string>;
}

export interface NewCommit {
  readonly name: string;
  /** The commit under the new one. Empty for the first one. */
  readonly parent: string;
  /** The hash of the new text. Empty to take the memory away. */
  readonly blob: string;
  /** Takes the author and the time of this commit. */
  readonly like?: string;
}

/** The copy of the repository on this computer. It has no files, only what git keeps. */
export class Clone {
  readonly #folder: string;
  readonly #address: string;
  readonly #person: Readonly<Record<string, string>>;
  #isReady = false;
  #ssh: Record<string, string> | undefined;

  public constructor({ address, folder, person }: CloneOptions) {
    this.#folder = folder;
    this.#address = address;
    this.#person = person === undefined ? {} : nameWriter(person);
  }

  public get folder(): string {
    return this.#folder;
  }

  /** Several sessions can do this at the same moment, and one of them wins. */
  public async prepare(): Promise<void> {
    if (this.#isReady || (await isThere(this.#folder))) {
      this.#isReady = true;
      return;
    }
    const parent = path.dirname(this.#folder);
    await mkdir(parent, { mode: PRIVATE, recursive: true });
    const draft = await mkdtemp(path.join(parent, 'new-'));
    try {
      await askGit(draft, ['init', '--bare', '--quiet', '--template=']);
      await rename(draft, this.#folder);
    } catch (error) {
      if (!(await isThere(this.#folder))) {
        throw error;
      }
    } finally {
      await rm(draft, { force: true, recursive: true });
    }
    this.#isReady = true;
  }

  public async readRefs(): Promise<Refs> {
    const output = await this.#ask([
      'for-each-ref',
      '--format=%(objectname) %(refname)',
      'refs/udon',
    ]);
    const refs = new Map(
      output
        .split('\n')
        .filter((line) => line !== '')
        .map((line) => {
          const [hash = '', ref = ''] = line.split(' ');
          return [ref, hash];
        }),
    );
    const waiting = [...refs].filter(([ref]) => ref.startsWith(WAITING));
    return {
      team: refs.get(TEAM) ?? '',
      waiting: new Map(waiting.map(([ref, hash]) => [ref.slice(WAITING.length), hash])),
    };
  }

  /** Gets the newest commit of the team. Gives the reason when that did not work. */
  public async fetch(signal?: AbortSignal): Promise<string> {
    const env = await this.#findSsh();
    const { isOk, output, problem } = await runGit(
      this.#folder,
      ['ls-remote', '--', this.#address, BRANCH],
      { env, signal },
    );
    if (!isOk) {
      return problem;
    }
    const hash = findBranch(output.toString());
    if (hash !== '' && !(await this.#has(hash))) {
      const quiet = [
        '--no-auto-gc',
        '--no-recurse-submodules',
        '--no-tags',
        '--no-write-fetch-head',
      ];
      const got = await runGit(
        this.#folder,
        ['fetch', '--quiet', ...quiet, '--', this.#address, BRANCH],
        {
          env,
          signal,
        },
      );
      if (!got.isOk || !(await this.#has(hash))) {
        return got.problem;
      }
    }
    await this.#setTeam(hash);
    return '';
  }

  /**
   * The server takes a commit only when it stands on its newest one, so two people never overwrite
   * each other. Gives the reason when it did not take it.
   */
  public async push(commit: string, signal?: AbortSignal): Promise<string> {
    const env = await this.#findSsh();
    const { isOk, problem } = await runGit(
      this.#folder,
      ['push', '--no-follow-tags', '--quiet', '--', this.#address, `${commit}:${BRANCH}`],
      { env, signal },
    );
    if (!isOk) {
      return problem;
    }
    await this.#setTeam(commit);
    return '';
  }

  public async writeBlob(text: string): Promise<string> {
    return this.#ask(['hash-object', '--stdin', '-w'], text);
  }

  /** Makes a commit that changes one memory and nothing else. */
  public async commit({ blob, like, name, parent }: NewCommit): Promise<string> {
    const file = toFile(name);
    const before = parent === '' ? '' : await this.#ask(['ls-tree', '-z', parent]);
    const entries = before.split('\0').filter((line) => line !== '' && !line.endsWith(`\t${file}`));
    const all = blob === '' ? entries : [...entries, `100644 blob ${blob}\t${file}`];
    const tree = await this.#ask(['mktree', '-z'], all.map((line) => `${line}\0`).join(''));
    const base = parent === '' ? [] : ['-p', parent];
    const words = `${blob === '' ? 'Forget' : 'Remember'} ${name}`;
    const author = like === undefined ? {} : await this.#copyAuthor(like);
    const env = { ...this.#person, ...author };
    return this.#ask(['commit-tree', tree, ...base, '-m', words], '', env);
  }

  /** Empty for a commit that stands on nothing. */
  public async findParent(commit: string): Promise<string> {
    return this.#ask(['show', '--format=%P', '--no-patch', commit]);
  }

  /**
   * `before` is the commit that the caller knows, and an empty text is none. Gives false when another
   * session was faster.
   */
  public async setWaiting(name: string, next: string, before: string): Promise<boolean> {
    if (next === before) {
      return true;
    }
    const ref = WAITING + name;
    const known = before || '0'.repeat(next.length);
    const change = next === '' ? ['-d', ref, known] : [ref, next, known];
    const { isOk } = await runGit(this.#folder, ['update-ref', ...change]);
    return isOk;
  }

  async #setTeam(hash: string): Promise<void> {
    // Another session can be faster, and its commit is as good.
    await runGit(
      this.#folder,
      hash === '' ? ['update-ref', '-d', TEAM] : ['update-ref', TEAM, hash],
    );
  }

  async #copyAuthor(commit: string): Promise<Record<string, string>> {
    const said = await this.#ask(['show', '--format=%an%n%ae%n%aI', '--no-patch', commit]);
    const [name = '', email = '', date = ''] = said.split('\n');
    return { GIT_AUTHOR_DATE: date, GIT_AUTHOR_EMAIL: email, GIT_AUTHOR_NAME: name };
  }

  async #has(commit: string): Promise<boolean> {
    const { isOk } = await runGit(this.#folder, ['cat-file', '-e', `${commit}^{tree}`]);
    return isOk;
  }

  async #findSsh(): Promise<Record<string, string>> {
    this.#ssh ??= await findSsh(this.#folder);
    return this.#ssh;
  }

  async #ask(
    args: readonly string[],
    input = '',
    env: Readonly<Record<string, string>> = {},
  ): Promise<string> {
    const output = await askGit(this.#folder, args, { env, input });
    return output.toString().trimEnd();
  }
}

/**
 * Git also lists refs that only end with the name, for example a branch `a/refs/heads/udon-memory`.
 * Gives an empty text when the branch itself is not there.
 */
function findBranch(listed: string): string {
  const refs = listed.split('\n').map((line) => line.split('\t'));
  const [hash = ''] = refs.find(([, ref]) => ref === BRANCH) ?? [];
  return hash;
}

function nameWriter({ email, name }: Person): Record<string, string> {
  return {
    GIT_AUTHOR_EMAIL: email,
    GIT_AUTHOR_NAME: name,
    GIT_COMMITTER_EMAIL: email,
    GIT_COMMITTER_NAME: name,
  };
}

async function isThere(folder: string): Promise<boolean> {
  try {
    await stat(folder);
    return true;
  } catch {
    return false;
  }
}
