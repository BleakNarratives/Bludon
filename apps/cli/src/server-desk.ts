import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';

import { createCleaner, findSession, listSessions } from '@udon/session';
import { stopSession } from '@udon/session-host';
import type { WantedSession } from '@udon/session-host';
import type { Backend } from '@udon/tui';

import { chooseModel, chooseSandbox, listSandboxes, shorten } from './home.ts';
import { createModelBackend, findModelProblem } from './model-backend.ts';
import { createSessionBackend, createStarter } from './session-backend.ts';

/** What the screen of the developer needs to know before it opens. */
export interface DeskState {
  /** The whole path. */
  readonly folder: string;
  readonly hasSessions: boolean;
  readonly model: string;
  readonly newAgents: Backend['newAgents'];
  readonly problem: string | undefined;
  readonly sandbox: string | undefined;
  /** The path as a person reads it. */
  readonly shown: string;
}

/**
 * What the developer can do on a server, apart from one session. Sign-ins and keys are not here:
 * they stay on the computer where somebody types them.
 */
export type ServerDesk = Pick<
  Backend,
  | 'answerAway'
  | 'cleanUp'
  | 'deleteSession'
  | 'deleteWork'
  | 'findSetupPlace'
  | 'forgetMemory'
  | 'listAway'
  | 'listMemories'
  | 'listModels'
  | 'listPlaces'
  | 'listSessions'
  | 'readBranch'
  | 'readHistory'
  | 'readRecipe'
  | 'readSessionName'
  | 'readUsualPlace'
  | 'renameSession'
  | 'saveUsualPlace'
  | 'startAway'
  | 'stopAway'
  | 'syncMemories'
  | 'takeSetupHint'
> & {
  readonly describe: () => Promise<DeskState>;
  /** Finds a session of any project. `latest` is the last one of this folder. */
  readonly findSession: (id: string) => Promise<{ readonly folder: string; readonly id: string }>;
};

/** `folder` is as the developer wrote it: from the home folder, like `scp` has it. */
export async function createServerDesk(home: string, folder: string): Promise<ServerDesk> {
  const repo = await findFolder(folder);
  // The end of the connection stops the program, and so the work of the cleaner.
  const { signal } = new AbortController();
  const cleaner = createCleaner({ home, sandboxes: listSandboxes(home), signal });
  const { newAgents, startAway } = await createStarter(home, repo);
  const sessions = createSessionBackend(home, repo, { sandbox: undefined, signal });
  return {
    answerAway: sessions.answerAway,
    cleanUp: async () => cleaner.clean(repo),
    deleteSession: async (id) => {
      await stopSession(home, id);
      await cleaner.deleteSession(id);
    },
    deleteWork: cleaner.deleteWork,
    describe: async () => {
      const [earlier, model, sandbox] = await Promise.all([
        listSessions(home, repo),
        chooseModel(home),
        chooseSandbox(undefined, repo),
      ]);
      return {
        folder: repo,
        hasSessions: earlier.length > 0,
        model,
        newAgents,
        problem: await findModelProblem(home, model),
        sandbox,
        shown: shorten(repo),
      };
    },
    findSession: async (id) => {
      const found = await findSession(home, repo, id);
      return { folder: found.repo, id: found.id };
    },
    findSetupPlace: sessions.findSetupPlace,
    forgetMemory: sessions.forgetMemory,
    listAway: sessions.listAway,
    listMemories: sessions.listMemories,
    listModels: createModelBackend(home, repo).listModels,
    listPlaces: sessions.listPlaces,
    listSessions: sessions.listSessions,
    readBranch: sessions.readBranch,
    readHistory: sessions.readHistory,
    readRecipe: sessions.readRecipe,
    readSessionName: sessions.readSessionName,
    readUsualPlace: sessions.readUsualPlace,
    renameSession: sessions.renameSession,
    saveUsualPlace: sessions.saveUsualPlace,
    startAway,
    stopAway: sessions.stopAway,
    syncMemories: sessions.syncMemories,
    takeSetupHint: sessions.takeSetupHint,
  };
}

/** A new session has no record yet. An earlier one opens again where it was. */
export async function completeWanted(
  home: string,
  {
    folder,
    sessionId,
    wanted,
  }: {
    readonly folder: string;
    readonly sessionId: string;
    readonly wanted: WantedSession;
  },
): Promise<WantedSession> {
  return {
    ...wanted,
    resume: (await isKnown(home, folder, sessionId)) ? sessionId : undefined,
    sandbox: await chooseSandbox(wanted.moveTo?.place, folder),
  };
}

async function isKnown(home: string, folder: string, sessionId: string): Promise<boolean> {
  try {
    await findSession(home, folder, sessionId);
    return true;
  } catch {
    return false;
  }
}

async function findFolder(folder: string): Promise<string> {
  const own = Bun.env['HOME'] ?? '/';
  const named = path.resolve(own, folder.replace(/^~(?=\/|$)/u, '.'));
  try {
    const real = await realpath(named);
    const info = await stat(real);
    if (info.isDirectory()) {
      return real;
    }
  } catch {
    // The same answer as for a file.
  }
  throw new Error(`The server has no folder ${named}.`);
}
