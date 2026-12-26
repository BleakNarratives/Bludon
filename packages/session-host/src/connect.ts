import { once } from 'node:events';
import { connect } from 'node:net';
import type { Socket } from 'node:net';

import { WorkLeftError } from '@udon/events';
import type { Outcome } from '@udon/events';
import type { UdonSession } from '@udon/session';
import { RpcSession } from 'capnweb';
import type { RpcStub } from 'capnweb';

import { findAddress } from './address.ts';
import type { Address } from './address.ts';
import type { Door } from './door.ts';
import type { HostedDelivery, OpenedSession, SessionStatus, WantedSession } from './protocol.ts';
import { Screen } from './screen.ts';
import type { ScreenDialogs } from './screen.ts';
import { createWire, ProcessEndedError } from './wire.ts';

const RETRY_MS = 10;
/** A sandbox can take some time to stop. */
const CLOSING_MS = 20_000;

export interface HostedSession
  extends
    OpenedSession,
    Pick<
      UdonSession,
      | 'abort'
      | 'changeDecision'
      | 'check'
      | 'closePort'
      | 'describePlace'
      | 'openPort'
      | 'runFlow'
      | 'send'
      | 'settleFile'
      | 'stopPart'
      | 'suggest'
    > {
  readonly tellPart: (name: string, message: string) => Promise<boolean>;
  readonly keepDecisions: (ids: readonly string[]) => Promise<void>;
  readonly keepServers: () => Promise<void>;
  readonly stopDecision: () => Promise<void>;
  readonly prepareDelivery: () => Promise<HostedDelivery | undefined>;
  readonly readSideNote: () => Promise<void>;
  readonly steer: (message: string) => Promise<boolean>;
  readonly takeUnread: () => Promise<readonly string[]>;
  readonly waitForTurn: () => Promise<Outcome>;
  /** Settles when the process of the session has gone. */
  readonly ended: Promise<void>;
  /** Leaves the session. It goes on while the agent works, and then it closes. Gives true when it goes on. */
  readonly leave: () => Promise<boolean>;
  /** Sends a message and leaves at once. */
  readonly sendAway: (message: string) => Promise<void>;
  /** Stops the work and closes the session. */
  readonly close: () => Promise<void>;
}

export interface ConnectOptions extends ScreenDialogs {
  readonly home: string;
  readonly sessionId: string;
  readonly wanted: WantedSession;
  /** Starts the process of the session, when it does not run yet. */
  readonly command: readonly string[];
  /** The folder of the project. */
  readonly folder: string;
  /** The program ends, so it waits for nothing more. The process of the session closes on its own. */
  readonly signal: AbortSignal;
}

/** Connects a screen to the process of a session, and starts that process when it is missing. */
export async function connectSession(options: ConnectOptions): Promise<HostedSession> {
  const deadline = performance.now() + CLOSING_MS;
  let mayBreak = true;
  while (performance.now() < deadline) {
    try {
      const session = await tryToOpen(options);
      if (session !== undefined) {
        return session;
      }
    } catch (error) {
      // It can end between the connection and the question. A second time is no accident.
      options.signal.throwIfAborted();
      if (!(error instanceof ProcessEndedError) || !mayBreak) {
        throw error;
      }
      mayBreak = false;
    }
    await Bun.sleep(RETRY_MS);
  }
  throw new Error('This session still closes. Open it again in a moment.');
}

/** Gives nothing while the process of the session closes, because its work ended a moment ago. */
async function tryToOpen(options: ConnectOptions): Promise<HostedSession | undefined> {
  const address = await findAddress(options.home, options.sessionId);
  options.signal.throwIfAborted();
  const socket = (await tryToConnect(address)) ?? (await start(address, options));
  const giveUp = (): void => {
    socket.destroy();
  };
  options.signal.addEventListener('abort', giveUp);
  const ended = waitForEnd(socket);
  const door = new RpcSession<Door>(createWire(socket)).getRemoteMain();
  try {
    const opened = await door.open(options.wanted, new Screen(options));
    if ('isClosing' in opened) {
      socket.end();
      return undefined;
    }
    if ('workLeft' in opened) {
      throw new WorkLeftError(opened.workLeft);
    }
    void closeOnSignal(options.signal, { door, ended, socket });
    const { history, id, isWorking, stopReason, waiting } = opened;
    return {
      ...createCalls(door),
      ...createEnds(door, socket, ended),
      ended,
      history,
      id,
      isWorking,
      stopReason,
      waiting,
    };
  } catch (error) {
    socket.end();
    throw error;
  } finally {
    options.signal.removeEventListener('abort', giveUp);
  }
}

/** Says what a session does now. Gives nothing when it has no process. */
export async function readStatus(
  home: string,
  sessionId: string,
): Promise<SessionStatus | undefined> {
  const socket = await tryToConnect(await findAddress(home, sessionId));
  if (socket === undefined) {
    return undefined;
  }
  try {
    return await new RpcSession<Door>(createWire(socket)).getRemoteMain().readStatus();
  } catch {
    return undefined;
  } finally {
    socket.end();
  }
}

/** Stops the work of a session and ends its process. Does nothing when it has none. */
export async function stopSession(home: string, sessionId: string): Promise<void> {
  const socket = await tryToConnect(await findAddress(home, sessionId));
  if (socket === undefined) {
    return;
  }
  const ended = waitForEnd(socket);
  await askWhenThere(new RpcSession<Door>(createWire(socket)).getRemoteMain().close());
  socket.end();
  await ended;
}

/** Asks for the end of the session, and does not wait for it. */
async function closeOnSignal(
  signal: AbortSignal,
  {
    door,
    ended,
    socket,
  }: { readonly door: RpcStub<Door>; readonly ended: Promise<void>; readonly socket: Socket },
): Promise<void> {
  const close = (): void => {
    void askWhenThere(door.close());
    socket.end(() => {
      socket.destroy();
    });
  };
  signal.addEventListener('abort', close);
  await ended;
  signal.removeEventListener('abort', close);
}

function createCalls(
  door: RpcStub<Door>,
): Omit<HostedSession, keyof OpenedSession | 'close' | 'ended' | 'leave' | 'sendAway'> {
  return {
    abort: async () => {
      await askWhenThere(door.abort());
    },
    changeDecision: async (id, way) => door.changeDecision(id, way),
    check: async (order) => door.check(order),
    closePort: async (port) => door.closePort(port),
    describePlace: async () => door.describePlace(),
    keepDecisions: async (ids) => {
      await askWhenThere(door.keepDecisions(ids));
    },
    keepServers: async () => door.keepServers(),
    openPort: async (port) => door.openPort(port),
    prepareDelivery: async () => door.prepareDelivery(),
    readSideNote: async () => {
      await askWhenThere(door.readSideNote());
    },
    runFlow: async (order) => door.runFlow(order),
    send: async (message) => door.send(message),
    settleFile: async (file, choice) => door.settleFile(file, choice),
    steer: async (message) => door.steer(message),
    stopDecision: async () => {
      await askWhenThere(door.stopDecision());
    },
    stopPart: async (name) => door.stopPart(name),
    suggest: async () => askWhenThere(door.suggest()),
    takeUnread: async () => (await askWhenThere(door.takeUnread())) ?? [],
    tellPart: async (name, message) => door.tellPart(name, message),
    waitForTurn: async () => door.waitForTurn(),
  };
}

function createEnds(
  door: RpcStub<Door>,
  socket: Socket,
  ended: Promise<void>,
): Pick<HostedSession, 'close' | 'leave' | 'sendAway'> {
  return {
    close: async () => {
      await askWhenThere(door.close());
      socket.end();
      await ended;
    },
    leave: async () => {
      const goesOn = await askWhenThere(door.leave());
      socket.end();
      await ended;
      return goesOn ?? false;
    },
    sendAway: async (message) => {
      await door.sendAway(message);
      socket.end();
      await ended;
    },
  };
}

/** A process that has gone does nothing any more, and that is what these calls want to know. */
async function askWhenThere<Answer>(asked: PromiseLike<Answer>): Promise<Answer | undefined> {
  try {
    return await asked;
  } catch {
    return undefined;
  }
}

async function start(
  address: Address,
  { command, folder, signal }: Pick<ConnectOptions, 'command' | 'folder' | 'signal'>,
): Promise<Socket> {
  const host = Bun.spawn([...command], {
    cwd: folder,
    // A closed terminal must not stop it.
    detached: true,
    stderr: Bun.file(address.log),
    stdin: 'ignore',
    stdout: 'ignore',
    windowsHide: true,
  });
  host.unref();
  while (host.exitCode === null && host.signalCode === null) {
    const socket = await tryToConnect(address);
    if (socket !== undefined) {
      return socket;
    }
    signal.throwIfAborted();
    await Bun.sleep(RETRY_MS);
  }
  const reason = await Bun.file(address.log).text();
  throw new Error(`The process of the session did not start.\n${reason.trim()}`);
}

async function tryToConnect({ socket: place }: Address): Promise<Socket | undefined> {
  const socket = connect(place);
  try {
    await once(socket, 'connect');
    return socket;
  } catch {
    socket.destroy();
    return undefined;
  }
}

async function waitForEnd(socket: Socket): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<boolean>();
  socket.on('close', () => {
    resolve(true);
  });
  await promise;
}
