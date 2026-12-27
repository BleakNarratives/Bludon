import { PERSON_MARK, readAuthor, signAsGuest } from '@udon/events';
import { readHistory, readSessionName } from '@udon/session';
import { RpcTarget } from 'capnweb';
import type { RpcStub } from 'capnweb';
import { z } from 'zod';

import { findDoor, readStatus } from './connect.ts';
import type { OpenDoor } from './connect.ts';
import { GuestNews, showToGuest } from './guest-news.ts';
import { findGuest } from './guests.ts';
import type { Guest } from './guests.ts';
import type { OpenedSession, WatchLink } from './protocol.ts';
import type { Entered, SharedSession } from './remote-types.ts';
import type { Sockets } from './serve.ts';

const LOOK_MS = 1000;
const MAX_MESSAGE = 20_000;
const MAX_TITLE = 80;

/** TypeScript does not check what another program sends. */
const sessionId = z.uuid();
const callId = z.uuid();
const mark = z.strictObject({ event: z.int().nonnegative(), story: z.string() }).optional();
const message = z.string().trim().min(1).max(MAX_MESSAGE);

export interface GuestGateOptions {
  readonly home: string;
  /** From the line of the SSH key, and never from the guest. */
  readonly guestId: string;
  readonly sockets: Sockets;
  readonly version: string;
  /** The guest does not follow, so the connection ends. */
  readonly onStuck: () => void;
}

export interface GuestVisit {
  /** Settles when it is time to look again, because the session opened or closed. */
  readonly ended: () => Promise<void>;
  readonly opened: OpenedSession;
}

/** The one session that this connection shows. */
interface Watched extends Omit<OpenDoor, 'opened'> {
  readonly id: string;
}

/**
 * All that a guest can do: see the sessions of the invitation, and write when the developer allowed
 * it. It is a wall of its own: no call here leads to the calls of the developer.
 */
export class GuestGate extends RpcTarget {
  readonly #options: GuestGateOptions;
  #watched: Watched | undefined;

  public constructor(options: GuestGateOptions) {
    super();
    this.#options = options;
  }

  public async enter(): Promise<Entered> {
    const { name } = await this.#findGuest();
    return { guest: { name }, version: this.#options.version };
  }

  /** Says that this side is there. */
  public ping(): string {
    return this.#options.version;
  }

  public async listSessions(): Promise<readonly SharedSession[]> {
    const { sessions } = await this.#findGuest();
    const { home } = this.#options;
    return Promise.all(
      sessions.map(async ({ id, mayWrite }) => {
        const [name, status] = await Promise.all([readSessionName(home, id), readStatus(home, id)]);
        const said = name === '' ? await readFirstWords(home, id) : name;
        return { id, isOpen: status !== undefined, mayWrite, title: said };
      }),
    );
  }

  /** Shows a session. When nobody has it open, this shows what was said until now. */
  public async watch(id: unknown, link: RpcStub<WatchLink>, seen: unknown): Promise<GuestVisit> {
    const { home } = this.#options;
    const wanted = sessionId.parse(id);
    const { mayWrite, name } = await this.#check(wanted);
    this.#stopWatching();
    const found = await findDoor(home, wanted);
    if (found !== undefined) {
      this.#options.sockets.add(found.socket);
      const news = new GuestNews(link.dup(), this.#options.onStuck);
      try {
        const opened = await found.door.watch({ mayWrite, name }, news, mark.parse(seen));
        // Another call could be faster.
        this.#stopWatching();
        this.#watched = { ...found, id: wanted };
        void this.#closeOnChange(this.#watched, mayWrite);
        return { ended: async () => found.ended, opened };
      } catch {
        // It opens or closes now.
        found.socket.destroy();
      }
    }
    const history = await readHistory(home, wanted);
    return {
      ended: async () => this.#waitForOpen(wanted),
      opened: {
        history: history.flatMap((event) => showToGuest(event) ?? []),
        id: wanted,
        isWorking: false,
        startsOver: true,
        stopReason: undefined,
        waiting: [],
      },
    };
  }

  /** The agent gets it with the name of the guest. It is never an order for Udon itself. */
  public async say(id: unknown, text: unknown, call: unknown): Promise<void> {
    const wanted = sessionId.parse(id);
    const { mayWrite, name } = await this.#check(wanted);
    if (!mayWrite) {
      throw new Error('You can watch this session, and not write to it.');
    }
    const said = message.parse(text);
    if (/^[\p{Z}\p{C}]*[/!]/u.test(said)) {
      throw new Error('Only the developer can use commands.');
    }
    // The right is for this session, so the message must not reach another one.
    if (this.#watched?.id !== wanted) {
      throw new Error('Nobody has this session open now, so nobody can answer you.');
    }
    const signed = signAsGuest(cutLinks(removeHidden(said)), name, PERSON_MARK);
    await this.#watched.door.sendAsGuest(signed, callId.parse(call));
  }

  /** The developer can change the rights at any time, so each call looks. */
  async #findGuest(): Promise<Guest> {
    const guest = await findGuest(this.#options.home, this.#options.guestId);
    if (guest === undefined) {
      throw new Error('This invitation does not count any more.');
    }
    return guest;
  }

  async #check(wanted: string): Promise<{ readonly mayWrite: boolean; readonly name: string }> {
    const { name, sessions } = await this.#findGuest();
    const session = sessions.find((one) => one.id === wanted);
    if (session === undefined) {
      throw new Error('You are not invited to this session.');
    }
    return { mayWrite: session.mayWrite, name };
  }

  #stopWatching(): void {
    this.#watched?.socket.destroy();
    this.#watched = undefined;
  }

  /** The screens show who can write. So with another right, the guest has to come in again. */
  async #closeOnChange({ id, socket }: Watched, couldWrite: boolean): Promise<void> {
    while (!socket.destroyed) {
      await Bun.sleep(LOOK_MS);
      if (!(await this.#hasRight(id, couldWrite))) {
        socket.destroy();
      }
    }
  }

  async #hasRight(id: string, couldWrite: boolean): Promise<boolean> {
    try {
      const { mayWrite } = await this.#check(id);
      return mayWrite === couldWrite;
    } catch {
      return false;
    }
  }

  async #waitForOpen(id: string): Promise<void> {
    while ((await readStatus(this.#options.home, id)) === undefined) {
      await Bun.sleep(LOOK_MS);
    }
    // It has to open first.
    await Bun.sleep(LOOK_MS);
  }
}

/** The developer must see all that the agent reads. */
function removeHidden(text: string): string {
  return text.replaceAll(/[\p{Cf}\p{Co}\p{Default_Ignorable_Code_Point}]/gu, '');
}

/** Udon reads a picture that somebody dropped on its screen. A guest must not name one of the server. */
function cutLinks(text: string): string {
  return text.replaceAll('](<', '] (<');
}

/** A session without a name is known by its first message. */
async function readFirstWords(home: string, id: string): Promise<string> {
  const history = await readHistory(home, id);
  const first = history.find((event) => event.type === 'user_message');
  return first === undefined ? '' : readAuthor(first.text).text.slice(0, MAX_TITLE);
}
