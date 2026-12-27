import { lstat, mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { MemoryChange, MemoryStore } from '@udon/provider-api';

const NAME = /^[a-z\d][a-z\d-]{0,59}$/u;
const ENDING = '.md';
/** A larger file is no memory. */
const MAX_BYTES = 65_536;
/** Other people on this computer cannot read a memory. */
const PRIVATE = { file: 0o600, folder: 0o700 } as const;

/**
 * A folder with one Markdown file for each memory, so a person can read and change them too.
 */
export class MemoryFolder implements MemoryStore {
  readonly #top: string;

  public constructor(top: string) {
    this.#top = top;
  }

  public async list(): Promise<readonly string[]> {
    const files = await this.#listFiles();
    return files
      .filter((file) => file.endsWith(ENDING))
      .map((file) => file.slice(0, -ENDING.length))
      .filter((name) => NAME.test(name))
      .toSorted();
  }

  public async read(name: string): Promise<string> {
    const file = this.#find(name);
    const state = await look(file);
    return state?.isFile() === true && state.size <= MAX_BYTES ? Bun.file(file).text() : '';
  }

  public async replace(name: string, { before, next }: MemoryChange): Promise<boolean> {
    const file = this.#find(name);
    if ((await this.read(name)) !== before) {
      return false;
    }
    if (next === '') {
      await rm(file, { force: true });
      return true;
    }
    // Another session never reads half of a file.
    const draft = `${file}.${crypto.randomUUID()}.tmp`;
    try {
      await mkdir(this.#top, { mode: PRIVATE.folder, recursive: true });
      await writeFile(draft, next, { flag: 'wx', mode: PRIVATE.file });
      await rename(draft, file);
      return true;
    } finally {
      await rm(draft, { force: true });
    }
  }

  #find(name: string): string {
    if (!NAME.test(name)) {
      throw new Error('The name of a memory has only small letters, digits and "-".');
    }
    return path.join(this.#top, name + ENDING);
  }

  async #listFiles(): Promise<readonly string[]> {
    try {
      return await readdir(this.#top);
    } catch {
      return [];
    }
  }
}

async function look(file: string): Promise<Awaited<ReturnType<typeof lstat>> | undefined> {
  try {
    return await lstat(file);
  } catch {
    return undefined;
  }
}
