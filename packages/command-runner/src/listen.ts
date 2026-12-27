import { once } from 'node:events';
import { createServer } from 'node:net';
import type { Server, Socket } from 'node:net';

import type { Forward } from '@udon/provider-api';

import { isPortTaken } from './port.ts';

const LOCAL = '127.0.0.1';

/**
 * Opens a port on this computer for a server in a sandbox. `join` connects each connection with the
 * server there. It is the same port, or another one when that is taken.
 */
export async function listenHere(port: number, join: (socket: Socket) => void): Promise<Forward> {
  const open = new Set<Socket>();
  const server = createServer({ allowHalfOpen: true }, (socket) => {
    open.add(socket);
    socket.on('error', () => {
      socket.destroy();
    });
    socket.on('close', () => {
      open.delete(socket);
    });
    join(socket);
  });
  await listen(server, (await isPortTaken(port)) ? 0 : port);
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error(`Port ${port} got no address on this computer.`);
  }
  return {
    port: address.port,
    [Symbol.asyncDispose]: async () => {
      const closed = once(server, 'close');
      server.close();
      for (const socket of open) {
        socket.destroy();
      }
      await closed;
    },
  };
}

/** Only this computer can connect. */
async function listen(server: Server, port: number): Promise<void> {
  const start = async (wanted: number): Promise<void> => {
    server.listen(wanted, LOCAL);
    await once(server, 'listening');
  };
  try {
    await start(port);
  } catch {
    // Another program was faster, or the port needs more rights.
    await start(0);
  }
}
