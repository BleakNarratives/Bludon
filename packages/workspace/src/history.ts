import type { Git } from './git.ts';
import { Line } from './line.ts';
import { readChanges } from './trees.ts';
import type { Entry, FileChange, Trees } from './trees.ts';

/** How far back an editor can still have an old text open. */
const COMMITS = 400;
const VERSIONS = 10;
const MAX_BYTES = 1_000_000;
const RECEIVED = 'received';
const SENT = 'sent';
const RECORD_START = '\u0001';

/** What a side had on its disk, one commit for each change. */
export interface History {
  /** The tree that the side had the last time. */
  readonly tree: () => string;
  /** `received` means that Udon wrote it, `sent` that the side changed it. */
  readonly add: (tree: string, how: 'received' | 'sent') => Promise<void>;
  /**
   * Finds the files that look like an old text with a new change in it. An editor writes such a
   * file when it was open while the other side changed it, and that change would be lost.
   */
  readonly findOldTexts: (changes: readonly FileChange[]) => Promise<readonly string[]>;
}

export interface HistoryOptions {
  readonly git: Git;
  readonly trees: Trees;
  readonly reference: string;
  /** Gives what a new side has on its disk. */
  readonly start: () => Promise<string> | string;
}

export async function openHistory(options: HistoryOptions): Promise<History> {
  const { git, reference, start, trees } = options;
  const line = await new Line(git, reference).load();
  if (line.tree === undefined) {
    await line.add(await start(), SENT);
  }
  return {
    add: async (tree, how) => line.add(tree, how),
    findOldTexts: async (changes) => {
      const edited = changes.filter((change) => isText(change.before) && isText(change.after));
      if (edited.length === 0) {
        return [];
      }
      const replaced = await readReplaced(git, reference);
      const found: string[] = [];
      for (const change of edited) {
        const old = replaced.get(change.path);
        if (old !== undefined && (await isFromOldText(trees, change, old))) {
          found.push(change.path);
        }
      }
      return found;
    },
    tree: () => line.tree ?? '',
  };
}

/** Links and other repositories have a mode of their own. */
function isText(entry: Entry | null): boolean {
  return entry?.mode.startsWith('100') ?? false;
}

interface Versions {
  /** What the side has had since Udon last wrote the file. To go back to one of these is no accident. */
  readonly current: Set<string>;
  /** What the file held before Udon wrote it. */
  readonly old: Set<string>;
}

/** Gives the versions of each file that Udon replaced on this side. */
async function readReplaced(git: Git, reference: string): Promise<ReadonlyMap<string, Versions>> {
  const { output } = await git([
    'log',
    `--max-count=${COMMITS}`,
    `--format=${RECORD_START}%s%x00`,
    '--raw',
    '-z',
    '--no-abbrev',
    '--no-renames',
    '--diff-filter=M',
    reference,
  ]);
  const files = new Map<string, Versions>();
  for (const record of output.toString().split(RECORD_START)) {
    const end = record.indexOf('\0');
    const isReceived = record.slice(0, end) === RECEIVED;
    for (const change of readChanges(record.slice(end + 1))) {
      note(files, change, isReceived);
    }
  }
  return new Map([...files].filter(([, { old }]) => old.size > 0));
}

/** The newest change comes first. */
function note(files: Map<string, Versions>, change: FileChange, isReceived: boolean): void {
  const versions = files.getOrInsertComputed(change.path, () => ({
    current: new Set<string>(),
    old: new Set<string>(),
  }));
  const [before, after] = [change.before?.content ?? '', change.after?.content ?? ''];
  if (versions.old.size === 0) {
    versions.current.add(after);
    (isReceived ? versions.old : versions.current).add(before);
  } else if (versions.old.size < VERSIONS) {
    versions.old.add(before);
  }
}

async function isFromOldText(
  trees: Trees,
  { after, before }: FileChange,
  { current, old }: Versions,
): Promise<boolean> {
  if (after === null || before === null || current.has(after.content)) {
    return false;
  }
  if (old.has(after.content)) {
    return true;
  }
  const saved = await readText(trees, after.content);
  const known = await readText(trees, before.content);
  if (saved === undefined || known === undefined) {
    return false;
  }
  const distance = countChanged(known, saved);
  for (const version of old) {
    const text = await readText(trees, version);
    if (text !== undefined && countChanged(text, saved) < distance) {
      return true;
    }
  }
  return false;
}

async function readText(trees: Trees, content: string): Promise<string | undefined> {
  const bytes = await trees.readContent(content);
  return bytes.length > MAX_BYTES || bytes.includes(0)
    ? undefined
    : new TextDecoder().decode(bytes);
}

function countChanged(before: string, after: string): number {
  return Bun.diff
    .lines(before, after)
    .filter((part) => part.added || part.removed)
    .reduce((total, { count }) => total + count, 0);
}
