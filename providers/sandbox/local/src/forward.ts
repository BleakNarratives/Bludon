import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { connect, createServer } from 'node:net';
import type { Server, Socket } from 'node:net';

import type { Forward } from '@udon/provider-api';

import type { Engine } from './engines.ts';

/** `localhost` can mean both. */
const LOCAL = ['127.0.0.1', '::1'] as const;
const LOOK_LIMIT_MS = 500;

/** Joins its input and output with a server in the container. The image has no `nc`. */
const JOIN = `
import os, socket, sys, threading, time
for host in ("127.0.0.1", "::1"):
    try:
        server = socket.create_connection((host, int(sys.argv[1])), 5)
        break
    except OSError:
        pass
else:
    sys.exit(1)
# Without a server, the system can connect a program to itself.
if server.getsockname() == server.getpeername():
    sys.exit(1)
server.settimeout(None)

def send():
    while data := os.read(0, 65536):
        server.sendall(data)
    server.shutdown(socket.SHUT_WR)
    # Nobody may be there any more, and a server can send for ever. The end of an answer still comes.
    time.sleep(10)
    os._exit(0)

threading.Thread(target=send, daemon=True).start()
try:
    while data := server.recv(65536):
        sys.stdout.buffer.write(data)
        sys.stdout.buffer.flush()
except OSError:
    pass
os._exit(0)
`;

/**
 * Opens a port of a container on this computer. An engine can only open ports when a container
 * starts, and nobody knows them then. So each connection is a program in the container.
 */
export async function forwardPort(
  { program }: Engine,
  container: string,
  port: number,
): Promise<Forward> {
  const open = new Set<Socket>();
  const server = createServer({ allowHalfOpen: true }, (socket) => {
    open.add(socket);
    const child = spawn(
      program,
      ['exec', '--interactive', container, 'python3', '-c', JOIN, String(port)],
      { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true },
    );
    const end = (): void => {
      open.delete(socket);
      socket.destroy();
      child.kill('SIGKILL');
    };
    // Either side can go away at any time. Then the other one goes too.
    child.on('error', end);
    child.stdin.on('error', end);
    socket.on('error', end);
    socket.on('close', end);
    socket.pipe(child.stdin);
    child.stdout.pipe(socket);
  });
  await listen(server, (await isTaken(port)) ? 0 : port);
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
    server.listen(wanted, LOCAL[0]);
    await once(server, 'listening');
  };
  try {
    await start(port);
  } catch {
    // Another program was faster, or the port needs more rights.
    await start(0);
  }
}

/**
 * A server of the developer can listen at all addresses. Then the system still gives us the port
 * at one of them, and the developer would reach the sandbox instead of their own server.
 */
async function isTaken(port: number): Promise<boolean> {
  const answers = await Promise.all(LOCAL.map(async (host) => answersAt(host, port)));
  return answers.includes(true);
}

async function answersAt(host: string, port: number): Promise<boolean> {
  const socket = connect({ host, port });
  try {
    await once(socket, 'connect', { signal: AbortSignal.timeout(LOOK_LIMIT_MS) });
    // Without a server, the system can connect a program to itself.
    return socket.localPort !== socket.remotePort;
  } catch {
    return false;
  } finally {
    socket.destroy();
  }
}
