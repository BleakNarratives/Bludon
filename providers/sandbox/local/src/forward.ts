import { spawn } from 'node:child_process';

import { listenHere } from '@udon/command-runner';
import type { Forward } from '@udon/provider-api';

import type { Engine } from './engines.ts';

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
  return listenHere(port, (socket) => {
    const child = spawn(
      program,
      ['exec', '--interactive', container, 'python3', '-c', JOIN, String(port)],
      { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true },
    );
    const end = (): void => {
      socket.destroy();
      child.kill('SIGKILL');
    };
    // Either side can go away at any time. Then the other one goes too.
    child.on('error', end);
    child.stdin.on('error', end);
    socket.on('close', end);
    socket.pipe(child.stdin);
    child.stdout.pipe(socket);
  });
}
