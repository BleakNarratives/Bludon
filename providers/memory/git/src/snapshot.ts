import { askGit } from './run-git.ts';

const ENDING = '.md';
const NAME = /^[a-z\d][a-z\d-]{0,59}$/u;
const ENTRY = /^(?<mode>\d+) (?<kind>\w+) (?<hash>[\da-f]+) +(?<size>\d+|-)\t(?<file>[^]*)$/u;
/** A larger file is no memory. */
const MAX_BYTES = 65_536;
const MARK = '\u0002';
const MS = 1000;

export interface StoredFile {
  readonly hash: string;
  /** Empty when the file is no memory, for example a link or a very large file. */
  readonly text: string;
}

/** The files of one commit. A commit never changes, so this stays right. */
export type Snapshot = ReadonlyMap<string, StoredFile>;

export interface Written {
  readonly author: string;
  readonly writtenAt: number;
}

export function isName(name: string): boolean {
  return NAME.test(name);
}

export function toFile(name: string): string {
  return name + ENDING;
}

/** Reads the files without writing them to the disk, so a link in the repository leads nowhere. */
export async function readSnapshot(repository: string, commit: string): Promise<Snapshot> {
  if (commit === '') {
    return new Map();
  }
  const listed = await askGit(repository, ['ls-tree', '-l', '-z', commit]);
  const files = listed
    .toString()
    .split('\0')
    .flatMap((line) => {
      const { file = '', hash = '', kind, mode = '', size } = ENTRY.exec(line)?.groups ?? {};
      const name = file.slice(0, -ENDING.length);
      const isMemory = kind === 'blob' && mode.startsWith('100') && Number(size) <= MAX_BYTES;
      return file.endsWith(ENDING) && isName(name) ? [{ hash, isMemory, name }] : [];
    });
  const wanted = files.filter(({ isMemory }) => isMemory).map(({ hash }) => hash);
  const texts = await readBlobs(repository, wanted);
  return new Map(
    files.map(({ hash, isMemory, name }) => [
      name,
      { hash, text: isMemory ? (texts.get(hash) ?? '') : '' },
    ]),
  );
}

/** One git reads all of them, because a company has many. */
async function readBlobs(
  repository: string,
  hashes: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  const texts = new Map<string, string>();
  if (hashes.length === 0) {
    return texts;
  }
  const output = await askGit(repository, ['cat-file', '--batch'], { input: hashes.join('\n') });
  let at = 0;
  while (at < output.length) {
    const start = output.indexOf('\n', at) + 1;
    const [hash = '', , size = ''] = output.toString('utf8', at, start).trim().split(' ');
    const end = start + Number(size);
    texts.set(hash, output.toString('utf8', start, end));
    at = end + 1;
  }
  return texts;
}

/** Finds the last writer of each file. */
export async function readWriters(
  repository: string,
  commit: string,
): Promise<ReadonlyMap<string, Written>> {
  const writers = new Map<string, Written>();
  if (commit === '') {
    return writers;
  }
  const format = `--format=${MARK}%at %an <%ae>`;
  const output = await askGit(repository, ['log', '--name-only', '--no-renames', format, commit]);
  // The newest commit comes first.
  for (const part of output.toString().split(MARK).slice(1)) {
    const [head = '', ...files] = part.split('\n');
    const space = head.indexOf(' ');
    const written = {
      author: head.slice(space + 1),
      writtenAt: Number(head.slice(0, space)) * MS,
    };
    for (const file of files.filter((one) => one.endsWith(ENDING))) {
      const name = file.slice(0, -ENDING.length);
      if (!writers.has(name)) {
        writers.set(name, written);
      }
    }
  }
  return writers;
}
