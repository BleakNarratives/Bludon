import { once } from 'node:events';
import { rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import type { Socket } from 'node:net';

import { RpcSession } from 'capnweb';

import { findAddress } from './address.ts';
import type { BackgroundLimits } from './background.ts';
import { Door } from './door.ts';
import { LiveSession } from './live.ts';
import type { OnNotice, OpenHosted } from './open-hosted.ts';
import { createWire } from './wire.ts';

/** A process that nobody connects to has no work. */
const ALONE_MS = 30_000;
const GOODBYE_MS = 1000;

export interface HostOptions {
  readonly home: string;
  readonly limits: BackgroundLimits;
  readonly sessionId: string;
  readonly open: OpenHosted;
  readonly onNotice: OnNotice;
}

/** Runs one session for the screens that connect, until nobody needs it. */
export async function hostSession({
  home,
  limits,
  onNotice,
  open,
  sessionId,
}: HostOptions): Promise<void> {
  const live = new LiveSession(open, limits, onNotice);
  const { log, socket } = await findAddress(home, sessionId);
  const alone = setTimeout(() => {
    if (!live.isUsed) {
      void live.close();
    }
  }, ALONE_MS);
  const connections = new Set<Socket>();
  const server = createServer((connection) => {
    connections.add(connection);
    connection.on('close', () => {
      connections.delete(connection);
    });
    welcome(live, connection);
  });
  // A process that broke leaves its socket. The lock of the session decides who has it.
  await rm(socket, { force: true });
  server.listen(socket);
  await once(server, 'listening');
  const stop = (): void => {
    void live.close();
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  await live.ended;
  clearTimeout(alone);
  const closed = once(server, 'close');
  server.close();
  // The last answer is still on its way to the screen.
  await Promise.race([closed, Bun.sleep(GOODBYE_MS)]);
  for (const connection of connections) {
    connection.destroy();
  }
  await rm(log, { force: true });
}

function welcome(live: LiveSession, connection: Socket): void {
  const door = new Door(live);
  const session = new RpcSession(createWire(connection), door);
  // The screen left, or its terminal was closed.
  session.getRemoteMain().onRpcBroken(() => {
    void door.leave();
  });
}
