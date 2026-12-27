import { once } from 'node:events';
import { connect } from 'node:net';
import type { Socket } from 'node:net';

import { WorkLeftError } from '@udon/events';
import { RpcSession } from 'capnweb';
import type { RpcStub } from 'capnweb';

import { findAddress } from './address.ts';
import type { Address } from './address.ts';
import type { Door } from './door.ts';
import { askWhenThere, createCalls } from './hosted-session.ts';
import type { HostedSession } from './hosted-session.ts';
import type { SessionStatus, WantedSession } from './protocol.ts';
import { Screen } from './screen.ts';
import type { ScreenDialogs } from './screen.ts';
import { createWire, ProcessEndedError } from './wire.ts';

const RETRY_MS = 10;
/** A sandbox can take some time to stop. */
const CLOSING_MS = 20_000;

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

/** Answers the agent of a session without a screen. Gives false when its question is gone. */
export async function answerSession(
  home: string,
  sessionId: string,
  { isYes, questionId }: { readonly isYes: boolean; readonly questionId: string },
): Promise<boolean> {
  const socket = await tryToConnect(await findAddress(home, sessionId));
  if (socket === undefined) {
    return false;
  }
  const door = new RpcSession<Door>(createWire(socket)).getRemoteMain();
  const isTaken = await askWhenThere(door.answer(questionId, isYes));
  socket.end();
  return isTaken ?? false;
}

/** Stops the work of a session and ends its process. The list of the agents says who stopped it. */
export async function stopWork(home: string, sessionId: string): Promise<void> {
  await endProcess(home, sessionId, async (door) => door.stop());
}

/** Ends the process of a session. Does nothing when it has none. */
export async function stopSession(home: string, sessionId: string): Promise<void> {
  await endProcess(home, sessionId, async (door) => door.close());
}

/** Waits until the process has gone, so nobody says "stopped" about work that goes on. */
async function endProcess(
  home: string,
  sessionId: string,
  end: (door: RpcStub<Door>) => Promise<void>,
): Promise<void> {
  const socket = await tryToConnect(await findAddress(home, sessionId));
  if (socket === undefined) {
    return;
  }
  const ended = waitForEnd(socket);
  await askWhenThere(end(new RpcSession<Door>(createWire(socket)).getRemoteMain()));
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
