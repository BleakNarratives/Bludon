import { mkdir, readdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { openGit } from './git.ts';
import { isAt } from './side.ts';
import { splitFields } from './trees.ts';
import type { Entry, Trees } from './trees.ts';

const IGNORE_FILE = '.gitignore';
/** It has secrets, also when nobody wrote a rule for it. Git does not track the names that come here. */
const SECRETS_FILE = '.env';
/** A set without a file. Its name comes before those of all others. */
const NO_RULES = '0';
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
    // Without a rule in the project, the rules that are only on this computer still count.
    await mkdir(path.join(this.#rules, NO_RULES), { recursive: true });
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

  /**
   * Keeps the rules of the developer, if they changed one. `before` and `after` are what their
   * folder had. A rule of the agent is there too, and it must not open what the developer closes.
   */
  public async learn(before: string, after: string): Promise<void> {
    const changes = await this.#trees.compare(before, after);
    const changed = changes.filter(({ path: name }) => isIgnoreFile(name));
    if (changed.length === 0) {
      return;
    }
    const files = await this.#readLatest();
    for (const { after: now, before: old, path: name } of changed) {
      const known = files.get(name) ?? '';
      files.delete(name);
      if (now !== null && isPlainFile(now)) {
        files.set(name, keepOwnRules(this.#read(now), this.#read(old), known));
      }
    }
    await this.#save(files);
  }

  /** Gives the files that the developer keeps private. */
  public async pickPrivate(names: readonly string[]): Promise<ReadonlySet<string>> {
    const asked = names.filter((name) => !this.#shared.some((place) => isAt(name, place)));
    if (asked.length === 0) {
      return new Set();
    }
    const sets = await this.#listSets();
    const found = await Promise.all(sets.map(async (set) => this.#check(set, asked)));
    const secrets = asked.filter((name) => path.posix.basename(name) === SECRETS_FILE);
    return new Set([...found.flat(), ...secrets]);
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

  #read(entry: Entry | null): string {
    if (entry === null) {
      return '';
    }
    // Git reads over one byte order mark. With none left, both see the same rules.
    const text = new TextDecoder().decode(this.#trees.readContent(entry.content));
    return text.replace(/^\uFEFF+/u, '');
  }

  /** Gives the rules of the developer as they are now. The names of the sets are in their order. */
  async #readLatest(): Promise<Map<string, string>> {
    const sets = await this.#listSets();
    const latest = sets.toSorted().at(-1) ?? this.#rules;
    const names = await readdir(latest, { recursive: true, withFileTypes: true });
    const files = names
      .filter((one) => one.isFile())
      .map((one) => path.join(one.parentPath, one.name));
    const texts = await Promise.all(files.map(async (file) => Bun.file(file).text()));
    return new Map(
      files.map((file, index) => [
        path.relative(latest, file).replaceAll(path.sep, '/'),
        texts[index] ?? '',
      ]),
    );
  }

  async #save(files: ReadonlyMap<string, string>): Promise<void> {
    const set = path.join(this.#rules, Bun.randomUUIDv7());
    // A set that is only partly written has another name, and nobody reads it.
    const draft = `${set}.new`;
    await mkdir(draft);
    for (const [name, text] of files) {
      await Bun.write(path.join(draft, name), text);
    }
    await rename(draft, set);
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

/** Leaves out each "but not this" rule that the developer did not write. */
function keepOwnRules(now: string, before: string, known: string): string {
  const [old, own] = [readRules(before), readRules(known)] as const;
  return now
    .split('\n')
    .filter((line) => !line.startsWith('!') || !old.has(line.trimEnd()) || own.has(line.trimEnd()))
    .join('\n');
}

/** An editor can change the end of each line, and the rule is still the same. */
function readRules(text: string): ReadonlySet<string> {
  return new Set(text.split('\n').map((line) => line.trimEnd()));
}
