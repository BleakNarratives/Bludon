import type { RemoteServer } from '@udon/session-host';
import type { Backend } from '@udon/tui';

import type { DeskState, ServerDesk } from './server-desk.ts';

export type Server = RemoteServer<ServerDesk>;

/** What only the computer with the screen has. */
export type OwnParts = Pick<
  Backend,
  | 'copy'
  | 'hasIcons'
  | 'isForAgent'
  | 'isWebPage'
  | 'notifies'
  | 'openUrl'
  | 'saveSettings'
  | 'settings'
  | 'share'
  | 'version'
>;

const NO_KEYS =
  'Udon sends no key and no sign-in over the network. Do this on the server: open "udon" there over SSH.';
const FOR_DEVELOPER = 'Only the developer can do this.';

/** The usual screen, with a session and a project on a server behind it. */
export function createRemoteBackend(server: Server, state: DeskState, own: OwnParts): Backend {
  const { folder, newAgents, sandbox, shown } = state;
  return {
    ...own,
    ...createDeskCalls(server, folder),
    ...createSignIns(NO_KEYS),
    folder: `${shown} on ${server.address}`,
    newAgents,
    open: async (options, onEvent) => {
      const { mode, model, moveTo, session, ...dialogs } = options;
      return server.open({
        folder,
        ...dialogs,
        onEvent,
        sessionId: session ?? Bun.randomUUIDv7(),
        wanted: { mode, model, moveTo },
      });
    },
    // A path of this computer says nothing to the server.
    readDrop: always([]),
    sandbox,
  };
}

type DeskCalls = Pick<Backend, Exclude<keyof ServerDesk, 'describe' | 'findSession'>>;

function createDeskCalls({ ask, tryOnce }: Server, folder: string): DeskCalls {
  return {
    answerAway: async (id, question, isYes) =>
      ask(async (gate) => gate.desk(folder).answerAway(id, question, isYes)),
    cleanUp: async () => ask(async (gate) => gate.desk(folder).cleanUp()),
    deleteSession: async (id) => ask(async (gate) => gate.desk(folder).deleteSession(id)),
    deleteWork: async (id) => ask(async (gate) => gate.desk(folder).deleteWork(id)),
    findSetupPlace: async () => ask(async (gate) => gate.desk(folder).findSetupPlace()),
    forgetMemory: async (memory) => ask(async (gate) => gate.desk(folder).forgetMemory(memory)),
    listAway: async () => ask(async (gate) => gate.desk(folder).listAway()),
    listMemories: async () => ask(async (gate) => gate.desk(folder).listMemories()),
    listModels: async () => ask(async (gate) => gate.desk(folder).listModels()),
    listPlaces: async (current) => ask(async (gate) => gate.desk(folder).listPlaces(current)),
    listSessions: async () => ask(async (gate) => gate.desk(folder).listSessions()),
    readBranch: async () => ask(async (gate) => gate.desk(folder).readBranch()),
    readHistory: async (id) => ask(async (gate) => gate.desk(folder).readHistory(id)),
    readRecipe: async () => ask(async (gate) => gate.desk(folder).readRecipe()),
    readSessionName: async (id) => ask(async (gate) => gate.desk(folder).readSessionName(id)),
    readUsualPlace: async () => ask(async (gate) => gate.desk(folder).readUsualPlace()),
    renameSession: async (id, name) =>
      ask(async (gate) => gate.desk(folder).renameSession(id, name)),
    saveUsualPlace: async (place) => ask(async (gate) => gate.desk(folder).saveUsualPlace(place)),
    startAway: async (task, choice) =>
      tryOnce(async (gate) => gate.desk(folder).startAway(task, choice)),
    stopAway: async (id) => ask(async (gate) => gate.desk(folder).stopAway(id)),
    syncMemories: async () => ask(async (gate) => gate.desk(folder).syncMemories()),
    takeSetupHint: async () => ask(async (gate) => gate.desk(folder).takeSetupHint()),
  };
}

/** The screen of a guest. The server refuses the rest too, so this only says it early. */
export function createGuestBackend(
  server: Server,
  own: OwnParts,
  visitor: NonNullable<Backend['visitor']>,
): Backend {
  const refuse = createRefusal(FOR_DEVELOPER);
  return {
    ...own,
    ...createSignIns(FOR_DEVELOPER),
    answerAway: refuse,
    cleanUp: always([]),
    deleteSession: refuse,
    deleteWork: refuse,
    findSetupPlace: refuse,
    folder: `a session on ${server.address}`,
    forgetMemory: refuse,
    listAway: always([]),
    listMemories: always([]),
    listModels: always([]),
    listPlaces: always([]),
    listSessions: always([]),
    newAgents: { folder: '', sandbox: undefined },
    open: async ({ onServer, session = '' }, onEvent) =>
      server.watch(session, { ...onServer, onEvent }),
    readBranch: nothing,
    readDrop: always([]),
    readHistory: always([]),
    readRecipe: always(''),
    readSessionName: async (id) => {
      const sessions = await server.listShared();
      return sessions.find((one) => one.id === id)?.title ?? '';
    },
    readUsualPlace: always(null),
    renameSession: refuse,
    sandbox: undefined,
    saveUsualPlace: refuse,
    startAway: refuse,
    stopAway: refuse,
    syncMemories: nothing,
    takeSetupHint: always(false),
    visitor,
  };
}

function createSignIns(
  reason: string,
): Pick<
  Backend,
  | 'addService'
  | 'changeService'
  | 'connect'
  | 'connectPlace'
  | 'connectService'
  | 'listServices'
  | 'listSources'
  | 'signIn'
> {
  const refuse = createRefusal(reason);
  return {
    addService: refuse,
    changeService: refuse,
    connect: refuse,
    connectPlace: refuse,
    connectService: refuse,
    listServices: refuse,
    listSources: always([]),
    signIn: refuse,
  };
}

function createRefusal(reason: string): () => Promise<never> {
  return async () => {
    await nothing();
    throw new Error(reason);
  };
}

function always<Answer>(answer: Answer): () => Promise<Answer> {
  return async () => {
    await Promise.resolve();
    return answer;
  };
}

async function nothing(): Promise<undefined> {
  await Promise.resolve();
}
