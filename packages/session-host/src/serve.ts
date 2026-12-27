import type { Socket } from 'node:net';

import { RpcSession } from 'capnweb';
import type { RpcTarget } from 'capnweb';

import { DeveloperGate } from './developer-gate.ts';
import type { ServerOptions } from './developer-gate.ts';
import { GuestGate } from './guest-gate.ts';
import { findGuest } from './guests.ts';
import { writeHello } from './hello.ts';
import { createLineWire, readLines } from './line-wire.ts';
import type { LineWire } from './line-wire.ts';

/** The other side says at least this often that it is there. */
export const PING_MS = 15_000;
const SILENCE_MS = 45_000;
const LOOK_MS = 1000;
/** A guest sends only short messages. */
const GUEST_LIMITS = { maxDepth: 16, maxMessageSize: 200_000 } as const;
const MAX_LINE = 32_000_000;
const GOODBYE_MS = 200;

/** What a gate opened, and what must close with it. */
export type Sockets = Set<Pick<Socket, 'destroy'>>;

/** Serves the developer over the input and the output of this process, until the other side goes. */
export async function serveDeveloper<Desk>(
  options: Omit<ServerOptions<Desk>, 'sockets'>,
): Promise<void> {
  const sockets: Sockets = new Set();
  await serve(new DeveloperGate({ ...options, sockets }), { maxLine: MAX_LINE, sockets });
}

/** Serves one guest. It ends when the developer takes the invitation back. */
export async function serveGuest(home: string, guestId: string, version: string): Promise<void> {
  const sockets: Sockets = new Set();
  let isStuck = false;
  const gate = new GuestGate({
    guestId,
    home,
    onStuck: () => {
      isStuck = true;
    },
    sockets,
    version,
  });
  await serve(gate, {
    isOver: async () => isStuck || (await findGuest(home, guestId)) === undefined,
    limits: GUEST_LIMITS,
    maxLine: GUEST_LIMITS.maxMessageSize,
    sockets,
  });
}

interface Terms {
  readonly isOver?: () => Promise<boolean>;
  readonly limits?: typeof GUEST_LIMITS;
  readonly maxLine: number;
  readonly sockets: Sockets;
}

async function serve(gate: RpcTarget, terms: Terms): Promise<void> {
  const { limits, maxLine, sockets } = terms;
  process.stdout.write(writeHello());
  const wire = createLineWire({
    close: () => {
      process.stdin.destroy();
    },
    lines: readLines(process.stdin, maxLine),
    write: (text) => {
      process.stdout.write(text);
    },
  });
  const session = new RpcSession(wire, gate, limits && { limits });
  // Without this, nobody reads what comes.
  session.getRemoteMain();
  await waitForEnd(wire, terms.isOver);
  // The last answer is still on its way.
  await Bun.sleep(GOODBYE_MS);
  for (const socket of sockets) {
    socket.destroy();
  }
  process.stdin.destroy();
}

/** A network that broke does not say so, so the other side has to say that it is there. */
async function waitForEnd(
  { heardAt, isLost, lost }: LineWire,
  isOver: Terms['isOver'],
): Promise<void> {
  while (!isLost() && performance.now() - heardAt() < SILENCE_MS) {
    await Promise.race([lost, Bun.sleep(LOOK_MS)]);
    if ((await isOver?.()) === true) {
      return;
    }
  }
}
