import path from 'node:path';

import type { CommandRunner, Sandbox } from '@udon/provider-api';

import { describeChanges, findStart, listContents, prepareDelivery } from './delivery.ts';
import type { ChangedFile, Delivery } from './delivery.ts';
import { openEngine } from './engine.ts';
import type { FileVersions } from './engine.ts';
import { News } from './news.ts';
import type { Waiting } from './news.ts';
import { openPlaces } from './places.ts';
import type { Question } from './questions.ts';
import { openFileRecord } from './record-of-files.ts';
import { createSyncedRunner } from './synced-runner.ts';
import { FolderWatcher } from './watch.ts';

export interface SharedFilesOptions {
  /** The folder of the developer. */
  readonly folder: string;
  /** Where the record of the files lives. The same job uses the same place again. */
  readonly state: string;
  readonly sandbox: Sandbox;
  /** Something else waits for the developer now. */
  readonly onWaiting?: (waiting: Waiting) => void;
  /** A sync in the background failed. The next one tries again. */
  readonly onError: (error: unknown) => void;
}

/** Keeps the folder of the developer and the folder in the sandbox equal. */
export interface SharedFiles extends AsyncDisposable {
  /** Runs commands in the sandbox. A command sees each save that was made before it started. */
  readonly runner: CommandRunner;
  /** Reads or changes files in the sandbox. The work sees each save, and the folder gets each change. */
  readonly work: <T>(work: () => Promise<T>) => Promise<T>;
  /** Makes both folders equal now, except for the files with an open question. */
  readonly sync: () => Promise<void>;
  /**
   * Sends a file that the developer kept out of git, or a folder with a slash at the end.
   * A `.gitignore` alone cannot do this, because the agent can change it too.
   */
  readonly share: (place: string) => Promise<void>;
  readonly waiting: () => Waiting;
  /** Gives the id of the content of each file, with each save that was made until now. */
  readonly list: () => Promise<ReadonlyMap<string, string>>;
  /** What is different since the job started, no matter who changed it and how. */
  readonly listChanges: () => Promise<readonly ChangedFile[]>;
  /** Finds what the folder has and the project, that it is a copy of, does not. */
  readonly prepareDelivery: (project: string) => Promise<Delivery>;
  readonly read: (question: Question) => Promise<FileVersions>;
  /** Settles a question. All sides get this content. Null deletes the file. */
  readonly answer: (question: Question, content: Uint8Array | null) => Promise<void>;
  /** Settles many deleted files, and only these. A yes deletes them on all sides, a no brings them back. */
  readonly answerDeleted: (names: readonly string[], isYes: boolean) => Promise<void>;
}

export async function openSharedFiles(options: SharedFilesOptions): Promise<SharedFiles> {
  const { onError, sandbox } = options;
  const [folder, state] = [path.resolve(options.folder), path.resolve(options.state)];
  const files = await openFileRecord(state, folder);
  const { commits, own, privacy, remote } = await openPlaces({ ...files, folder, sandbox, state });
  const news = new News(commits, onError, options.onWaiting);
  const engine = await openEngine(
    {
      ...files,
      onEqual: async (open) => news.tell(remote.history.tree(), open),
      places: [own, remote],
    },
    state,
  );
  const syncFolder = async (): Promise<void> => engine.sync([own]);
  const syncAll = async (): Promise<void> => engine.sync([own, remote]);
  await syncAll();
  const start = findStart(files.trees, own.history.tree());
  const delivery = { ...files, engine, privacy, readCopy: own.history.tree, state };
  const watcher = new FolderWatcher(syncFolder, onError).start(folder);
  return {
    answer: async (question, content) => {
      if (question.kind === 'in-the-way' && content !== null) {
        await privacy.share(question.path);
      }
      await engine.answer(question, content);
    },
    answerDeleted: async (names, isYes) => engine.answerDeleted(names, isYes),
    list: async () => {
      await syncFolder();
      return listContents(files.trees, own.history.tree());
    },
    listChanges: async () => {
      await syncAll();
      return describeChanges(files.trees, await files.trees.compare(start, own.history.tree()));
    },
    prepareDelivery: async (project) => {
      await syncAll();
      return prepareDelivery({ ...delivery, project });
    },
    read: async (question) => engine.read(question),
    runner: createSyncedRunner({ onError, runner: sandbox, syncAll, syncFolder }),
    share: async (place) => {
      await privacy.share(place);
      await syncFolder();
    },
    sync: syncAll,
    waiting: () => news.read(engine.questions),
    work: async (work) => {
      await syncFolder();
      const result = await work();
      await syncAll();
      return result;
    },
    [Symbol.asyncDispose]: async () => {
      watcher[Symbol.dispose]();
      await engine.idle();
    },
  };
}
