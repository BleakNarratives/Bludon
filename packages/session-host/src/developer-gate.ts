import { WorkLeftError } from '@udon/events';
import { RpcTarget } from 'capnweb';
import type { RpcStub } from 'capnweb';

import { openDoor } from './connect.ts';
import type { Door } from './door.ts';
import type { OpenedSession, RemoteSeat, ScreenLink, WantedSession, WorkLeft } from './protocol.ts';
import type { Entered } from './remote-types.ts';
import type { Sockets } from './serve.ts';

const SESSION_ID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/u;

export interface ServerOptions<Desk> {
  readonly home: string;
  readonly version: string;
  /** What the developer can do in a folder, apart from a session. */
  readonly createDesk: (folder: string) => Promise<Desk>;
  /** Fills in what only this computer knows, for example the usual sandbox of a project. */
  readonly complete: (order: Omit<OpenOrder, 'seat'>) => Promise<WantedSession>;
  readonly sockets: Sockets;
  /** The command that starts the process of a session. */
  readonly nameHost: (sessionId: string) => readonly string[];
}

export interface OpenOrder {
  readonly folder: string;
  readonly seat: RemoteSeat;
  readonly sessionId: string;
  readonly wanted: WantedSession;
}

export interface Visit {
  readonly door: RpcStub<Door>;
  /** Settles when the process of the session has gone. */
  readonly ended: () => Promise<void>;
  readonly opened: OpenedSession;
}

/** What the developer can do from another computer. SSH has checked who they are. */
export class DeveloperGate<Desk> extends RpcTarget {
  readonly #options: ServerOptions<Desk>;

  public constructor(options: ServerOptions<Desk>) {
    super();
    this.#options = options;
  }

  public enter(): Entered {
    return { guest: undefined, version: this.#options.version };
  }

  /** Says that this side is there. */
  public ping(): string {
    return this.#options.version;
  }

  public async desk(folder: string): Promise<Desk> {
    return this.#options.createDesk(folder);
  }

  public async open(
    { folder, seat, sessionId, wanted }: OpenOrder,
    link: RpcStub<ScreenLink>,
  ): Promise<Visit | WorkLeft> {
    if (!SESSION_ID.test(sessionId)) {
      throw new Error('This is not the id of a session.');
    }
    const { complete, home, nameHost } = this.#options;
    const full = await complete({ folder, sessionId, wanted });
    const kept = link.dup();
    try {
      const { door, ended, opened, socket } = await openDoor(
        {
          command: nameHost(sessionId),
          folder,
          home,
          sessionId,
          // The end of this process closes the connection, and the session keeps the seat.
          signal: new AbortController().signal,
          wanted: full,
        },
        async (found) => found.open(full, kept.dup(), seat),
      );
      this.#options.sockets.add(socket);
      return { door: door.dup(), ended: async () => ended, opened };
    } catch (error) {
      if (error instanceof WorkLeftError) {
        return { workLeft: error.files };
      }
      throw error;
    }
  }
}
