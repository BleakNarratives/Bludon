import { mkdir, readdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { openGit } from './git.ts';
import { isAt } from './side.ts';
import { splitFields } from './trees.ts';
import type { Entry, Trees } from './trees.ts';

const IGNORE_FILE = '.gitignore';
const NONE = 1;
const HERE = './';
const places = z.array(z.string());

/**
 * Knows what the developer keeps out of git. An agent can change a `.gitignore` too, so Udon keeps
 * each set of rules that the developer wrote. A new file must pass all of them before it leaves
 * the computer.
 */
export class Privacy {
  readonly #repository: string;
  readonly #rules: string;
  readonly #sharedFile: string;
  readonly #trees: Trees;
  #shared: readonly string[] = [];

  public constructor(repository: string, trees: Trees) {
    this.#repository = repository;
    this.#rules = path.join(repository, 'private');
    this.#sharedFile = path.join(repository, 'shared.json');
    this.#trees = trees;
  }

  public async load(): Promise<this> {
    await mkdir(this.#rules, { recursive: true });
    const file = Bun.file(this.#sharedFile);
    this.#shared = (await file.exists()) ? places.parse(await file.json()) : [];
    return this;
  }

  /** The developer wants this file, or this folder with a slash at the end, in the sandbox. */
  public async share(place: string): Promise<void> {
    this.#shared = [...this.#shared, place];
    await Bun.write(`${this.#sharedFile}.new`, JSON.stringify(this.#shared));
    await rename(`${this.#sharedFile}.new`, this.#sharedFile);
  }

  /** Keeps the rules in this tree, if the developer changed one of them. */
  public async learn(before: string, after: string): Promise<void> {
    const changes = await this.#trees.compare(before, after);
    if (!changes.some(({ path: name }) => isIgnoreFile(name))) {
      return;
    }
    const files = await this.#trees.list(after);
    const set = path.join(this.#rules, Bun.randomUUIDv7());
    // A set that is only partly written has another name, and nobody reads it.
    const draft = `${set}.new`;
    await mkdir(draft);
    for (const [name, entry] of files) {
      if (isIgnoreFile(name) && isPlainFile(entry)) {
        await Bun.write(path.join(draft, name), await this.#trees.readContent(entry.content));
      }
    }
    await rename(draft, set);
  }

  /** Gives the files that the developer keeps private. */
  public async pickPrivate(names: readonly string[]): Promise<ReadonlySet<string>> {
    const asked = names.filter((name) => !this.#shared.some((place) => isAt(name, place)));
    if (asked.length === 0) {
      return new Set();
    }
    const sets = await this.#listSets();
    const found = await Promise.all(sets.map(async (set) => this.#check(set, asked)));
    return new Set(found.flat());
  }

  async #check(set: string, names: readonly string[]): Promise<readonly string[]> {
    // This command knows no literal paths. The start keeps a name from being read as a pattern.
    const { output } = await openGit(this.#repository, set)(
      ['check-ignore', '--no-index', '-z', '--stdin'],
      {
        answers: [0, NONE],
        env: { GIT_LITERAL_PATHSPECS: '0' },
        input: names.map((name) => `${HERE}${name}\0`).join(''),
      },
    );
    return splitFields(output.toString()).map((name) => name.slice(HERE.length));
  }

  async #listSets(): Promise<readonly string[]> {
    const sets: string[] = [];
    for (const name of await readdir(this.#rules)) {
      const folder = path.join(this.#rules, name);
      if (name.endsWith('.new')) {
        await rm(folder, { force: true, recursive: true });
      } else {
        sets.push(folder);
      }
    }
    return sets;
  }
}

function isIgnoreFile(name: string): boolean {
  return path.posix.basename(name) === IGNORE_FILE;
}

function isPlainFile({ mode }: Entry): boolean {
  return mode.startsWith('100');
}
