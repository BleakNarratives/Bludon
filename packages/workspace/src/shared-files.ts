import path from 'node:path';

import type { CommandRunner, Sandbox } from '@udon/provider-api';

import { Engine } from './engine.ts';
import type { FileVersions } from './engine.ts';
import { Line } from './line.ts';
import { openPlaces } from './places.ts';
import { loadQuestions } from './questions.ts';
import type { Question } from './questions.ts';
import { openFileRecord } from './record-of-files.ts';
import { createSyncedRunner } from './synced-runner.ts';
import { openTrees } from './trees.ts';
import { FolderWatcher } from './watch.ts';

export interface SharedFilesOptions {
  /** The folder of the developer. */
  readonly folder: string;
  /** Where the record of the files lives. The same job uses the same place again. */
  readonly state: string;
  readonly sandbox: Sandbox;
  /** Says that the list of questions is another one now. */
  readonly onQuestions?: (questions: readonly Question[]) => void;
  /** A sync in the background failed. The next one tries again. */
  readonly onError: (error: unknown) => void;
}

/** Keeps the folder of the developer and the folder in the sandbox equal. */
export interface SharedFiles extends AsyncDisposable {
  /** Runs commands in the sandbox. A command sees each save that was made before it started. */
  readonly runner: CommandRunner;
  /** Makes both folders equal now, except for the files with an open question. */
  readonly sync: () => Promise<void>;
  /**
   * Sends a file that the developer kept out of git, or a folder with a slash at the end.
   * A `.gitignore` alone cannot do this, because the agent can change it too.
   */
  readonly share: (place: string) => Promise<void>;
  /**
   * Says that both sides made commits that do not follow each other. The commits of the agent wait
   * at `refs/udon/agent` in the repository of the developer, who has to merge them.
   */
  readonly areCommitsApart: () => boolean;
  readonly questions: () => readonly Question[];
  readonly read: (question: Question) => Promise<FileVersions>;
  /** Settles a question. All sides get this content. Null deletes the file. */
  readonly answer: (question: Question, content: Uint8Array | null) => Promise<void>;
}

export async function openSharedFiles(options: SharedFilesOptions): Promise<SharedFiles> {
  const { onError, sandbox } = options;
  const [folder, state] = [path.resolve(options.folder), path.resolve(options.state)];
  const git = await openFileRecord(state, folder);
  const trees = openTrees(git, state);
  const file = path.join(state, 'questions.json');
  const [empty, main, questions] = await Promise.all([
    trees.createEmpty(),
    new Line(git, 'refs/udon/main').load(),
    loadQuestions(file),
  ]);
  const { commits, own, privacy, remote } = await openPlaces({
    empty,
    folder,
    git,
    sandbox,
    state,
    trees,
  });
  const { onQuestions } = options;
  const places = [own, remote];
  const onEqual = async (): Promise<void> => {
    try {
      await commits.sync(remote.history.tree());
    } catch (error) {
      // The files matter more. The next sync tries the commits again.
      onError(error);
    }
  };
  const engine = new Engine({ empty, file, main, onEqual, onQuestions, places, questions, trees });
  const syncFolder = async (): Promise<void> => engine.sync([own]);
  const syncAll = async (): Promise<void> => engine.sync(places);
  await syncAll();
  const watcher = new FolderWatcher(syncFolder, onError).start(folder);
  return {
    answer: async (question, content) => {
      if (question.kind === 'in-the-way' && content !== null) {
        await privacy.share(question.path);
      }
      await engine.answer(question, content);
    },
    areCommitsApart: () => commits.isApart,
    questions: () => engine.questions,
    read: async (question) => engine.read(question),
    runner: createSyncedRunner({ onError, runner: sandbox, syncAll, syncFolder }),
    share: async (place) => {
      await privacy.share(place);
      await syncFolder();
    },
    sync: syncAll,
    [Symbol.asyncDispose]: async () => {
      watcher[Symbol.dispose]();
      await engine.idle();
    },
  };
}
