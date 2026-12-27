import { once } from 'node:events';
import { mkdir, readdir, rm } from 'node:fs/promises';
import { connect, createServer } from 'node:net';
import type { Socket } from 'node:net';
import path from 'node:path';

import type { GuestStep, Picture } from '@udon/events';
import { RpcSession, RpcTarget } from 'capnweb';

import { findAddress } from './address.ts';
import { createWire } from './wire.ts';

export interface ScreenInfo {
  readonly folder: string;
  readonly pid: number;
}

/** What an agent can do with a screen of Udon. The screen decides what each call may do. */
export interface SharedScreen {
  readonly act: (step: GuestStep, name: string) => Promise<void>;
  readonly read: () => Promise<Picture>;
  readonly info: Omit<ScreenInfo, 'pid'>;
  /** How many agents are connected now. */
  readonly onGuests: (count: number) => void;
}

export interface ConnectedScreen {
  readonly act: (step: GuestStep) => Promise<void>;
  readonly read: () => Promise<Picture>;
  readonly info: () => Promise<ScreenInfo>;
  readonly close: () => void;
  readonly isClosed: () => boolean;
}

/** A program can only call what stands here. */
class Window extends RpcTarget {
  readonly #screen: SharedScreen;

  public constructor(screen: SharedScreen) {
    super();
    this.#screen = screen;
  }

  public info(): ScreenInfo {
    return { ...this.#screen.info, pid: process.pid };
  }

  public async read(): Promise<Picture> {
    return this.#screen.read();
  }

  public async act(step: GuestStep, name = ''): Promise<void> {
    await this.#screen.act(step, name);
  }
}

/** Opens this screen for programs of the same user on this computer. Gives the end of it. */
export async function shareScreen(home: string, screen: SharedScreen): Promise<() => void> {
  const { socket } = await findAddress(home, nameScreen(process.pid));
  const connections = new Set<Socket>();
  const server = createServer((connection) => {
    connections.add(connection);
    screen.onGuests(connections.size);
    connection.on('close', () => {
      connections.delete(connection);
      screen.onGuests(connections.size);
    });
    const session = new RpcSession(createWire(connection), new Window(screen));
    session.getRemoteMain().onRpcBroken(() => {
      connection.destroy();
    });
  });
  await rm(socket, { force: true });
  server.listen(socket);
  await once(server, 'listening');
  const mark = path.join(await openMarks(home), String(process.pid));
  await Bun.write(mark, '');
  return () => {
    server.close();
    for (const connection of connections) {
      connection.destroy();
    }
    void rm(mark, { force: true });
  };
}

/** The screens that are shared now. */
export async function listScreens(home: string): Promise<readonly ScreenInfo[]> {
  const folder = await openMarks(home);
  const names = await readdir(folder);
  const found = await Promise.all(
    names.map(async (name) => {
      const screen = await connectScreen(home, Number(name));
      if (screen === undefined) {
        // Its Udon broke, or somebody stopped it.
        await rm(path.join(folder, name), { force: true });
        return;
      }
      try {
        return await screen.info();
      } finally {
        screen.close();
      }
    }),
  );
  return found.filter((info) => info !== undefined);
}

/** Gives nothing when the Udon with this process shares no screen. `name` says who uses it. */
export async function connectScreen(
  home: string,
  pid: number,
  name = '',
): Promise<ConnectedScreen | undefined> {
  const address = await findAddress(home, nameScreen(pid));
  const socket = connect(address.socket);
  try {
    await once(socket, 'connect');
  } catch {
    socket.destroy();
    return undefined;
  }
  const window = new RpcSession<Window>(createWire(socket)).getRemoteMain();
  return {
    act: async (step) => {
      await window.act(step, name);
    },
    close: () => {
      socket.destroy();
    },
    info: async () => window.info(),
    isClosed: () => socket.destroyed,
    read: async () => window.read(),
  };
}

function nameScreen(pid: number): string {
  return `screen ${pid}`;
}

async function openMarks(home: string): Promise<string> {
  const folder = path.join(home, 'run', 'screens');
  await mkdir(folder, { recursive: true });
  return folder;
}
