import type { Socket } from 'node:net';

import type { RpcTransport } from 'capnweb';

export class ProcessEndedError extends Error {
  public override readonly name = 'ProcessEndedError';

  public constructor() {
    super('The process of this session has stopped. Write to open it again.');
  }
}

/** The package knows web sockets and message ports. This is the same for a local socket: a line is a message. */
export function createWire(socket: Socket): RpcTransport {
  const { readable, writable } = new TransformStream<string, string>(
    undefined,
    undefined,
    new CountQueuingStrategy({ highWaterMark: Number.POSITIVE_INFINITY }),
  );
  const writer = writable.getWriter();
  const reader = readable.getReader();
  let rest = '';
  socket.setEncoding('utf8');
  socket.on('data', (data) => {
    const lines = (rest + String(data)).split('\n');
    rest = lines.pop() ?? '';
    for (const line of lines) {
      void writer.write(line);
    }
  });
  socket.on('error', () => {
    // The end of the socket says the same.
  });
  socket.on('close', () => {
    void writer.close();
  });
  return {
    abort: () => {
      socket.end();
    },
    receive: async () => {
      const { done, value } = await reader.read();
      if (done) {
        throw new ProcessEndedError();
      }
      return value;
    },
    send: (message) => {
      socket.write(`${message}\n`);
    },
  };
}
