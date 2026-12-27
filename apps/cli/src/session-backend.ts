import {
  findUsualPlace,
  forgetMemory,
  listAway,
  listMemories,
  listSessions,
  readHistory,
  readSessionName,
  renameSession,
  saveUsualPlace,
} from '@udon/session';
import type { EarlierSession as FoundSession } from '@udon/session';
import { answerSession, connectSession, readStatus, stopWork } from '@udon/session-host';
import type {
  ConnectOptions,
  HostedSession,
  ScreenDialogs,
  SessionStatus,
} from '@udon/session-host';
import type { Backend, EarlierSession } from '@udon/tui';

import { readBranch } from './branch.ts';
import { createDropReader } from './dropped-files.ts';
import { chooseSandbox, shorten } from './home.ts';
import { nameHostCommand } from './host.ts';
import { createPlaceBackend } from './place-backend.ts';
import { createSetupBackend } from './setup-backend.ts';

/** Nobody is there to answer, so the answer to each question is no. */
const NOBODY: ScreenDialogs = {
  onCall: answerNo,
  onEvent: () => {
    // The process of the session keeps the news for the next screen.
  },
  onRecipe: {
    allow: answerNo,
    askValue: async () => {
      await answerNo();
      return '';
    },
  },
  onRemote: answerNo,
  onStep: () => {
    // The list says that it starts.
  },
};

type SessionBackend = Pick<
  Backend,
  | 'answerAway'
  | 'connectPlace'
  | 'forgetMemory'
  | 'listAway'
  | 'listMemories'
  | 'listPlaces'
  | 'listSessions'
  | 'open'
  | 'readBranch'
  | 'readDrop'
  | 'readHistory'
  | 'readSessionName'
  | 'readUsualPlace'
  | 'renameSession'
  | 'saveUsualPlace'
  | 'stopAway'
> &
  ReturnType<typeof createSetupBackend>;

/** The sessions of one project, for the screen. */
export function createSessionBackend(
  home: string,
  repo: string,
  { sandbox, signal }: Pick<ConnectOptions, 'signal'> & { readonly sandbox: string | undefined },
): SessionBackend {
  const firsts = new Map<string, string>();
  const connect = createConnect(home, repo, sandbox);
  return {
    ...createPlaceBackend(home),
    ...createSetupBackend(home, repo, sandbox),
    answerAway: async (id, questionId, isYes) => answerSession(home, id, { isYes, questionId }),
    forgetMemory: async (memory) => forgetMemory(home, repo, memory),
    listAway: async () => {
      const found = await listAway(home, firsts);
      const sessions = await Promise.all(found.map(async (session) => describe(home, session)));
      // Somebody looks at the others now.
      return sessions.filter(({ state }) => state !== 'elsewhere' && state !== 'closed');
    },
    listMemories: async () => listMemories(home, repo),
    listSessions: async () => {
      const sessions = await listSessions(home, repo);
      return Promise.all(sessions.map(async (session) => describe(home, session)));
    },
    open: async ({ mode, model, moveTo, session, ...dialogs }, onEvent) =>
      connect(session ?? Bun.randomUUIDv7(), {
        ...dialogs,
        onEvent,
        signal,
        wanted: { mode, model, moveTo, resume: session },
      }),
    readBranch: async () => readBranch(repo),
    readDrop: createDropReader(home, repo),
    readHistory: async (id) => readHistory(home, id),
    readSessionName: async (id) => readSessionName(home, id),
    readUsualPlace: async () => {
      const { isChosen, place } = await findUsualPlace(home, repo);
      return isChosen ? place : null;
    },
    renameSession: async (id, name) => renameSession(home, id, name),
    saveUsualPlace: async (place) => saveUsualPlace(home, repo, place),
    stopAway: async (id) => stopWork(home, id),
  };
}

/** Starts agents in the folder where the developer started Udon. */
export async function createStarter(
  home: string,
  repo: string,
  sandbox?: string,
): Promise<Pick<Backend, 'newAgents' | 'startAway'>> {
  const connect = createConnect(home, repo, sandbox);
  return {
    newAgents: { folder: shorten(repo), sandbox: await chooseSandbox(sandbox, repo) },
    startAway: async (task, { mode, model }) => {
      const opened = await connect(Bun.randomUUIDv7(), {
        ...NOBODY,
        // The developer can leave at once, and the task must not get lost.
        signal: new AbortController().signal,
        wanted: { mode, model, startsAway: true },
      });
      await opened.sendAway(task);
    },
  };
}

type Connect = (
  id: string,
  options: Pick<ConnectOptions, keyof ScreenDialogs | 'signal' | 'wanted'>,
) => Promise<HostedSession>;

function createConnect(home: string, repo: string, sandbox: string | undefined): Connect {
  return async (id, { wanted, ...dialogs }) =>
    connectSession({
      ...dialogs,
      command: nameHostCommand(id),
      folder: repo,
      home,
      sessionId: id,
      wanted: {
        ...wanted,
        // The project can get a recipe while the screen is open.
        sandbox: await chooseSandbox(wanted.moveTo?.place ?? sandbox, repo),
      },
    });
}

async function describe(home: string, session: FoundSession): Promise<EarlierSession> {
  const { id, isCopy, isOpen, model, repo, sandbox, text, title, usedAt } = session;
  const status = isOpen ? await readStatus(home, id) : undefined;
  return {
    folder: shorten(repo),
    id,
    isCopy,
    model,
    question: status?.question,
    sandbox,
    state: isOpen ? nameState(status) : findEnd(session),
    text,
    title: title === '' ? (status?.title ?? '') : title,
    usedAt,
  };
}

/** Another process has the session. It can work there without a screen. */
function nameState(status: SessionStatus | undefined): EarlierSession['state'] {
  if (status?.isClosing === true) {
    return 'closed';
  }
  if (status === undefined || status.hasScreen) {
    return 'elsewhere';
  }
  if (status.question !== undefined) {
    return 'asks';
  }
  return status.isWaiting ? 'waits' : 'works';
}

async function answerNo(): Promise<boolean> {
  await Promise.resolve();
  return false;
}

function findEnd({ isReady, isStopped, isStoppedByYou }: FoundSession): EarlierSession['state'] {
  if (isStoppedByYou) {
    return 'halted';
  }
  if (isStopped) {
    return 'stopped';
  }
  return isReady ? 'ready' : 'closed';
}
