import path from 'node:path';

import { openRepository } from 'es-git';
import type { DiffFile, FileMode, Repository } from 'es-git';

import { readLine } from './git.ts';
import type { Git } from './git.ts';
import { Line } from './line.ts';

export const MISSING = '0000000000000000000000000000000000000000';
const MODES: ReadonlyMap<FileMode, string> = new Map([
  ['Blob', '100644'],
  ['BlobExecutable', '100755'],
  ['BlobGroupWritable', '100664'],
  ['Commit', '160000'],
  ['Link', '120000'],
  ['Tree', '040000'],
]);
/** How git writes changes for a program. */
const SHAPE = ['--raw', '-z', '--no-abbrev', '--no-renames'] as const;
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

/**
 * Works on folder contents that git stores as trees. Nothing here touches a file of the project.
 * The small steps of each save run in this process, because a new git takes many times longer.
 * All that looks at a folder or reads ignore rules stays with git itself: the package reads some
 * rules in another way, and a private file must not get out.
 */
export interface Trees {
  readonly createEmpty: () => Promise<string>;
  readonly edit: (tree: string, edits: Edits) => Promise<string>;
  readonly list: (tree: string) => Promise<Entries>;
  readonly compare: (before: string, after: string) => Promise<readonly FileChange[]>;
  /** Gives the files that are gone. One that moved is not, also when its text changed a little. */
  readonly findDeleted: (before: string, after: string) => Promise<readonly string[]>;
  /** Gives what each commit changed, from one commit up to another. */
  readonly readCommits: (before: string, after: string) => Promise<readonly FileChange[]>;
  readonly merge: (base: string, ours: string, theirs: string) => Promise<MergeResult>;
  readonly readContent: (content: string) => Uint8Array;
  /** Opens a row of commits in the record. */
  readonly openLine: (reference: string) => Line;
  readonly storeContent: (bytes: Uint8Array) => Promise<string>;
}

export async function openTrees(git: Git, repository: string): Promise<Trees> {
  const record = await openRepository(repository);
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
    compare: async (before, after) =>
      compare(record, before, after) ?? compareSlowly(git, before, after),
    createEmpty: async () => readLine(git(['mktree'])),
    edit,
    findDeleted: async (before, after) => {
      const { output } = await git([
        'diff-tree',
        '-r',
        '-z',
        '--find-renames',
        '--diff-filter=D',
        '--name-only',
        before,
        after,
      ]);
      return splitFields(output.toString());
    },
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
    openLine: (reference) => new Line(record, reference),
    readCommits: async (before, after) => readCommits(git, `${before}..${after}`),
    readContent: (content) => new Uint8Array(record.getObject(content).peelToBlob().content()),
    storeContent: async (bytes) =>
      readLine(git(['hash-object', '-w', '--no-filters', '--stdin'], { input: bytes })),
  };
}

/** Gives nothing when a name is not in UTF-8, because the package cannot give such a name. */
function compare(
  record: Repository,
  before: string,
  after: string,
): readonly FileChange[] | undefined {
  const changes: FileChange[] = [];
  const difference = record.diffTreeToTree(record.getTree(before), record.getTree(after), {
    includeTypechange: true,
  });
  for (const delta of difference.deltas()) {
    const [old, now] = [delta.oldFile(), delta.newFile()];
    const name = now.path();
    if (name === null) {
      return undefined;
    }
    changes.push({ after: toEntry(now), before: toEntry(old), path: name });
  }
  return changes;
}

async function compareSlowly(
  git: Git,
  before: string,
  after: string,
): Promise<readonly FileChange[]> {
  const { output } = await git(['diff-tree', '-r', ...SHAPE, before, after]);
  return readChanges(output.toString());
}

function toEntry(file: DiffFile): Entry | null {
  const [content, mode] = [file.id(), MODES.get(file.mode())];
  if (content === MISSING) {
    return null;
  }
  if (mode === undefined) {
    throw new Error(`Udon does not know this kind of file: ${file.path() ?? content}`);
  }
  return { content, mode };
}

/** The settings of the developer change what `git log` shows. They do not change these commands. */
async function readCommits(git: Git, range: string): Promise<readonly FileChange[]> {
  const { output: commits } = await git(['rev-list', range]);
  const { output } = await git(
    ['diff-tree', '--stdin', '-r', '-m', '--root', '--no-commit-id', ...SHAPE],
    { input: commits },
  );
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
      header = readHeader(field);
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

/** What is not read would pass each check, so an unknown line is an error. */
function readHeader(field: string): readonly string[] {
  const found = /^\s*:(?<fields>\d{6} \d{6} [\da-f]+ [\da-f]+) [A-Z]\d*$/u.exec(field);
  if (found?.groups?.['fields'] === undefined) {
    throw new Error(`Udon cannot read this line of git: ${field}`);
  }
  return found.groups['fields'].split(' ');
}

function readEntry(mode: string, content: string): Entry | null {
  return content === MISSING ? null : { content, mode };
}
