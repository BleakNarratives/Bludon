import { describeDifference } from './difference.ts';
import type { Engine, Place } from './engine.ts';
import type { Line } from './line.ts';
import { openProject } from './project-side.ts';
import type { ProjectOptions } from './project-side.ts';
import { findNewPlaces, isAt } from './side.ts';
import type { Edits, FileChange, Trees } from './trees.ts';

const START = 1;

export interface ChangedFile {
  readonly path: string;
  readonly kind: 'changed' | 'deleted' | 'new';
  /** Gives lines with a sign and a number, for example `+12 text`. */
  readonly readDifference: () => readonly string[];
}

/** What a session in a copy did, and the project does not have yet. */
export interface Delivery {
  readonly files: readonly ChangedFile[];
  /** Both sides changed these in the same place. The project keeps its own text. */
  readonly apart: readonly string[];
  /**
   * Writes the files into the project, or nothing when it changed in the meantime. Gives the
   * files that it left out, because the project has something private at their place.
   */
  readonly bring: () => Promise<readonly string[]>;
}

export interface DeliveryOptions extends ProjectOptions {
  readonly empty: string;
  /** The tree of the copy now. */
  readonly readCopy: () => string;
  /** The record has one user at a time. */
  readonly engine: Pick<Engine, 'inOrder'>;
}

/** Finds what the project lacks. It reads the project and changes nothing there. */
export async function prepareDelivery(options: DeliveryOptions): Promise<Delivery> {
  return options.engine.inOrder(async () => compareWithProject(options));
}

async function compareWithProject(options: DeliveryOptions): Promise<Delivery> {
  const { engine, readCopy, trees } = options;
  // The tree of the copy that the project already has.
  const known = trees.openLine('refs/udon/delivered');
  const base = known.tree ?? (await readStart(options));
  const project = await openProject(options, base);
  const last = project.history.tree();
  const before = await project.side.read(last);
  if (before !== last) {
    project.history.add(before, 'sent');
  }
  const copy = readCopy();
  const { conflicts, tree } = await trees.merge(base, before, copy);
  const apart = conflicts.map((one) => one.path);
  const changes = await trees.compare(before, tree);
  return {
    apart,
    bring: async () =>
      engine.inOrder(async () => {
        const left = await write(project, trees, { before, changes, tree });
        await remember(known, trees, { base, copy, open: [...apart, ...left] });
        return left;
      }),
    files: describeChanges(trees, changes),
  };
}

export function describeChanges(
  trees: Trees,
  changes: readonly FileChange[],
): readonly ChangedFile[] {
  return changes.map((change) => ({
    kind: describeKind(change),
    path: change.path,
    readDifference: () => describeDifference(trees, change),
  }));
}

/** A file that did not arrive must come again the next time. */
async function remember(
  known: Line,
  trees: Trees,
  { base, copy, open }: { readonly base: string; readonly copy: string; readonly open: string[] },
): Promise<void> {
  const files = await trees.list(base);
  const edits: Edits = new Map(open.map((name) => [name, files.get(name) ?? null]));
  known.add(await trees.edit(copy, edits), 'delivered');
}

async function write(
  { history, side }: Place,
  trees: Trees,
  {
    before,
    changes,
    tree,
  }: { readonly before: string; readonly changes: readonly FileChange[]; readonly tree: string },
): Promise<readonly string[]> {
  const files = await trees.list(before);
  const give = async (wanted: readonly FileChange[], to: string): Promise<readonly string[]> => {
    const result = await side.write({ from: before, newPlaces: findNewPlaces(wanted, files), to });
    if (result.kind === 'changed') {
      throw new Error('The project changed in the meantime, so Udon wrote nothing. Try it again.');
    }
    if (result.kind === 'written') {
      history.add(to, 'received');
      return [];
    }
    return result.places;
  };
  const taken = await give(changes, tree);
  if (taken.length === 0) {
    return [];
  }
  const isLeft = ({ before: old, path: name }: FileChange): boolean =>
    old === null && taken.some((place) => isAt(name, place));
  const left = changes.filter((change) => isLeft(change)).map((change) => change.path);
  const rest = await trees.edit(tree, new Map(left.map((name) => [name, null])));
  const again = await give(
    changes.filter((change) => !isLeft(change)),
    rest,
  );
  if (again.length > 0) {
    throw new Error('The project changed in the meantime, so Udon wrote nothing. Try it again.');
  }
  return left;
}

/** Gives what the copy had before the agent worked in it. */
async function readStart({ empty, git }: DeliveryOptions): Promise<string> {
  const { output } = await git([
    'log',
    '--no-show-signature',
    '--reverse',
    '--format=%T %s',
    'refs/udon/folder',
  ]);
  const [tree = empty, how] = output.toString().split('\n')[START]?.split(' ') ?? [];
  return how === 'sent' ? tree : empty;
}

function describeKind({ after, before }: FileChange): 'changed' | 'deleted' | 'new' {
  if (before === null) {
    return 'new';
  }
  return after === null ? 'deleted' : 'changed';
}

/** The files at the start of the job. A session that opens again keeps it. */
export function findStart(trees: Trees, now: string): string {
  const line = trees.openLine('refs/udon/start');
  if (line.tree === undefined) {
    line.add(now, 'start');
  }
  return line.tree ?? now;
}

/** Gives the content of each file, by its path. */
export async function listContents(
  trees: Trees,
  tree: string,
): Promise<ReadonlyMap<string, string>> {
  const entries = await trees.list(tree);
  return new Map([...entries].map(([name, { content }]) => [name, content]));
}
