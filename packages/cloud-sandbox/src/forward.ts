import type { Socket } from 'node:net';

import { listenHere } from '@udon/command-runner';
import type { Forward } from '@udon/provider-api';

import type { CloudMachine } from './machine.ts';
import { start } from './program.ts';

/**
 * Joins its input and output with a server in the machine. The output is text, because some
 * companies change bytes that are no text.
 */
const JOIN = `
import base64, os, socket, sys, threading, time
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
        print(base64.b64encode(data).decode(), flush=True)
except OSError:
    pass
os._exit(0)
`;

/**
 * Opens a port of a machine on this computer. Each connection is a program in the machine, so no
 * port is open at the company, and a database works too.
 */
export async function forwardPort(machine: CloudMachine, port: number): Promise<Forward> {
  return listenHere(port, (socket) => {
    void join(machine, port, socket);
  });
}

async function join(machine: CloudMachine, port: number, socket: Socket): Promise<void> {
  try {
    const { end, ended, kill, write } = await start(
      machine,
      ['python3', '-c', JOIN, String(port)],
      {
        onErrors: () => {
          // The developer sees that the connection ends.
        },
        onOutput: createLineReader((line) => {
          socket.write(Buffer.from(line, 'base64'));
        }),
      },
    );
    // Either side can go away at any time. Then the other one goes too.
    socket.on('close', () => {
      void Promise.allSettled([kill()]);
    });
    const chunks: AsyncIterable<Buffer> = socket.iterator({ destroyOnReturn: false });
    const send = async (): Promise<void> => {
      for await (const chunk of chunks) {
        await write(chunk);
      }
      await end();
      await ended;
    };
    await Promise.race([ended, send()]);
    socket.end();
  } catch {
    socket.destroy();
  }
}

/** A piece of output can end in the middle of a line. */
function createLineReader(onLine: (line: string) => void): (chunk: Buffer) => void {
  let rest = '';
  return (chunk) => {
    const lines = `${rest}${chunk.toString()}`.split('\n');
    rest = lines.pop() ?? '';
    for (const line of lines) {
      onLine(line);
    }
  };
}
