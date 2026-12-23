import path from 'node:path';

import { readLine } from './git.ts';
import type { Git } from './git.ts';

export const MISSING = '0000000000000000000000000000000000000000';
const CONFLICTED = 1;
const TAG_LENGTH = 6;
const BASE_STAGE = 1;
const OUR_STAGE = 2;
const THEIR_STAGE = 3;

/** A file in a tree: its mode and the id of its content. */
export interface Entry {
  readonly mode: string;
  readonly content: string;
}

export type Entries = ReadonlyMap<string, Entry>;
/** New entries for some paths. Null removes the file. */
export type Edits = ReadonlyMap<string, Entry | null>;

export interface FileChange {
  readonly path: string;
  readonly before: Entry | null;
  readonly after: Entry | null;
}

/** A file that two sides changed in a way that only a person can settle. */
export interface Conflict {
  readonly path: string;
  readonly base: Entry | null;
  readonly theirs: Entry | null;
}

export interface MergeResult {
  /** The merged tree. A file with a conflict stays as it is on our side. */
  readonly tree: string;
  readonly conflicts: readonly Conflict[];
}

/** Works on folder contents that git stores as trees. Nothing here touches a file of the project. */
export interface Trees {
  readonly createEmpty: () => Promise<string>;
  readonly edit: (tree: string, edits: Edits) => Promise<string>;
  readonly list: (tree: string) => Promise<Entries>;
  readonly compare: (before: string, after: string) => Promise<readonly FileChange[]>;
  /** Gives what each commit changed, from one commit up to another. */
  readonly readCommits: (before: string, after: string) => Promise<readonly FileChange[]>;
  readonly merge: (base: string, ours: string, theirs: string) => Promise<MergeResult>;
  readonly readContent: (content: string) => Promise<Uint8Array>;
  readonly storeContent: (bytes: Uint8Array) => Promise<string>;
}

export function openTrees(git: Git, repository: string): Trees {
  const edit = async (tree: string, edits: Edits): Promise<string> => {
    if (edits.size === 0) {
      return tree;
    }
    const env = { GIT_INDEX_FILE: path.join(repository, 'edit-index') };
    await git(['read-tree', tree], { env });
    const lines = [...edits].map(([name, entry]) =>
      entry === null ? `0 ${MISSING}\t${name}\0` : `${entry.mode} ${entry.content}\t${name}\0`,
    );
    await git(['update-index', '--add', '--replace', '-z', '--index-info'], {
      env,
      input: lines.join(''),
    });
    return readLine(git(['write-tree'], { env }));
  };
  return {
    compare: async (before, after) => {
      const { output } = await git([
        'diff-tree',
        '-r',
        '-z',
        '--no-abbrev',
        '--no-renames',
        before,
        after,
      ]);
      return readChanges(output.toString());
    },
    createEmpty: async () => readLine(git(['mktree'])),
    edit,
    list: async (tree) => {
      const { output } = await git(['ls-tree', '-r', '-z', '--full-tree', tree]);
      return new Map(splitFields(output.toString()).map((line) => readListed(line)));
    },
    merge: async (base, ours, theirs) => {
      const { exitCode, output } = await git(
        ['merge-tree', '--write-tree', '--no-messages', '-z', `--merge-base=${base}`, ours, theirs],
        { answers: [0, CONFLICTED] },
      );
      const [tree = '', ...stages] = splitFields(output.toString());
      if (exitCode === 0) {
        return { conflicts: [], tree };
      }
      const { conflicts, edits } = settle(readStages(stages));
      return { conflicts, tree: await edit(tree, edits) };
    },
    readCommits: async (before, after) => readCommits(git, `${before}..${after}`),
    readContent: async (content) => {
      const { output } = await git(['cat-file', 'blob', content]);
      return new Uint8Array(output);
    },
    storeContent: async (bytes) =>
      readLine(git(['hash-object', '-w', '--no-filters', '--stdin'], { input: bytes })),
  };
}

async function readCommits(git: Git, range: string): Promise<readonly FileChange[]> {
  const shape = ['--raw', '-z', '--format=', '--no-abbrev', '--no-renames'];
  const { output } = await git(['log', '-m', '--root', ...shape, range]);
  return readChanges(output.toString());
}

type Stages = ReadonlyMap<number, Entry>;

/** Git puts marks into a file with a conflict. This takes them out and decides what each side keeps. */
function settle(files: ReadonlyMap<string, Stages>): {
  readonly conflicts: readonly Conflict[];
  readonly edits: Edits;
} {
  const edits = new Map<string, Entry | null>();
  const conflicts: Conflict[] = [];
  for (const [name, stages] of files) {
    const base = stages.get(BASE_STAGE) ?? null;
    const ours = stages.get(OUR_STAGE) ?? null;
    const theirs = stages.get(THEIR_STAGE) ?? null;
    if (base !== null) {
      edits.set(name, ours);
      conflicts.push({ base, path: name, theirs });
    } else if (ours !== null && theirs !== null) {
      // Two new files on one path. Both stay.
      edits.set(name, ours);
      edits.set(nameApart(name, theirs), theirs);
    }
    // One entry without a base: git moved the file out of the way, and it stays there.
  }
  return { conflicts, edits };
}

function nameApart(name: string, { content }: Entry): string {
  const { base, dir, ext, name: stem } = path.posix.parse(name);
  const tag = content.slice(0, TAG_LENGTH);
  return path.posix.join(dir, ext === '' ? `${base}.${tag}` : `${stem}.${tag}${ext}`);
}

export function isSame(first: Entry | null | undefined, second: Entry | null | undefined): boolean {
  return first?.content === second?.content && first?.mode === second?.mode;
}

/** Reads the output of git with "-z": each field ends with a zero byte. */
export function splitFields(output: string): string[] {
  return output.split('\0').filter((field) => field !== '');
}

function readListed(line: string): [string, Entry] {
  const tab = line.indexOf('\t');
  const [mode = '', , content = ''] = line.slice(0, tab).split(' ');
  return [line.slice(tab + 1), { content, mode }];
}

function readStages(lines: readonly string[]): ReadonlyMap<string, Stages> {
  const files = new Map<string, Map<number, Entry>>();
  for (const line of lines) {
    const tab = line.indexOf('\t');
    const [mode = '', content = '', stage] = line.slice(0, tab).split(' ');
    const stages = files.getOrInsertComputed(line.slice(tab + 1), () => new Map<number, Entry>());
    stages.set(Number(stage), { content, mode });
  }
  return files;
}

/** Reads `:<mode> <mode> <content> <content> <status>`, then the path in the next field. */
export function readChanges(output: string): readonly FileChange[] {
  const changes: FileChange[] = [];
  let header: readonly string[] | undefined;
  for (const field of splitFields(output)) {
    if (header === undefined) {
      header = field.trimStart().slice(1).split(' ');
    } else {
      const [oldMode = '', newMode = '', oldContent = '', newContent = ''] = header;
      changes.push({
        after: readEntry(newMode, newContent),
        before: readEntry(oldMode, oldContent),
        path: field,
      });
      header = undefined;
    }
  }
  return changes;
}

function readEntry(mode: string, content: string): Entry | null {
  return content === MISSING ? null : { content, mode };
}
