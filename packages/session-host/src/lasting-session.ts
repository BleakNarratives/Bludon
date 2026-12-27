import { askWhenThere } from './hosted-session.ts';
import { News } from './news.ts';
import type { NewsEvents } from './news.ts';
import type { Mark, OpenedSession } from './protocol.ts';
import type { Line, ServerLink } from './server-link.ts';

/** What one connection has of a session. */
export interface OpenVisit<Door> {
  readonly door: Door;
  readonly ended: () => Promise<void>;
  readonly opened: OpenedSession;
}

export interface LastingOptions<Desk, Door> {
  readonly events: NewsEvents;
  readonly server: ServerLink<Desk>;
  /** Opens the session through this connection. `seen` is what the screen has already. */
  readonly visit: (
    line: Line<Desk>,
    news: News,
    seen: Mark | undefined,
  ) => Promise<OpenVisit<Door>>;
  /** When the session closes, wait until somebody opens it again. */
  readonly waitsForNext: boolean;
}

/** The end of a connection reaches all who wait for it within this time. */
const TURN_MS = 10;

const GONE =
  'The connection was lost, and the session closed in the meantime. Look if the agent has your last message, and send it again if not.';

/** One session on a server. It opens itself again after a broken connection, and nothing gets lost. */
export class LastingSession<Desk, Door> {
  readonly #options: LastingOptions<Desk, Door>;
  readonly #news: News;
  readonly #end = Promise.withResolvers<true>();
  readonly #stopListening: () => void;
  #visit: Promise<OpenVisit<Door>>;
  #line: Line<Desk> | undefined;
  #isLeft = false;
  /** It opened at least once. */
  #isOpen = false;
  /** Another process has the session now, which does not know the calls of before. */
  #round = 0;

  public constructor(options: LastingOptions<Desk, Door>) {
    this.#options = options;
    this.#news = new News(options.events);
    this.#stopListening = options.server.onLost(() => {
      if (!this.#isLeft) {
        options.events.onLost();
        this.#openAgain();
      }
    });
    this.#visit = this.#open();
    void this.#watch(this.#visit);
  }

  /** Settles when the process of the session has gone, or the server lets nobody in any more. */
  public get ended(): Promise<true> {
    return this.#end.promise;
  }

  public async opened(): Promise<OpenedSession> {
    const { opened } = await this.#findVisit();
    return opened;
  }

  /**
   * Asks again after a broken connection. The call needs an id when it must not happen twice.
   */
  public async ask<Answer>(work: (door: Door) => PromiseLike<Answer>): Promise<Answer> {
    const round = this.#round;
    for (;;) {
      const visit = await this.#findVisit();
      if (round !== this.#round) {
        throw new Error(GONE);
      }
      try {
        return await work(visit.door);
      } catch (error) {
        await Bun.sleep(TURN_MS);
        // The next one opens as soon as the connection breaks.
        if (visit === (await askWhenThere(this.#visit)) || this.#isLeft) {
          throw error;
        }
      }
    }
  }

  /** The screen goes. Without a connection, nobody can say that to the session, and it goes on. */
  public async leave(say: (door: Door) => PromiseLike<boolean>): Promise<boolean> {
    this.#isLeft = true;
    this.#stopListening();
    try {
      if (this.#options.server.isLost) {
        return true;
      }
      const { door } = await this.#visit;
      return (await askWhenThere(say(door))) ?? true;
    } finally {
      this.#end.resolve(true);
    }
  }

  async #open(seen?: Mark): Promise<OpenVisit<Door>> {
    const { server, visit } = this.#options;
    const line = await server.line;
    this.#line = line;
    return visit(line, this.#news, seen);
  }

  /** The connection can break while the session opens, and then it opens again. */
  async #findVisit(): Promise<OpenVisit<Door>> {
    for (;;) {
      const opening = this.#visit;
      try {
        return await opening;
      } catch (error) {
        await Bun.sleep(TURN_MS);
        if (this.#visit === opening || this.#isLeft) {
          throw error;
        }
      }
    }
  }

  #openAgain(): void {
    const seen = this.#news.mark;
    this.#news.hold();
    this.#visit = this.#comeBack(seen);
    void this.#watch(this.#visit);
  }

  async #comeBack(seen: Mark | undefined): Promise<OpenVisit<Door>> {
    const visit = await this.#open(seen);
    if (seen !== undefined && this.#news.mark?.story !== seen.story) {
      this.#round += 1;
    }
    this.#news.release(visit.opened.history, visit.opened.startsOver);
    return visit;
  }

  /** The process of a session can end while the connection stays. */
  async #watch(opening: Promise<OpenVisit<Door>>): Promise<void> {
    try {
      const visit = await opening;
      this.#isOpen = true;
      const line = this.#line;
      await askWhenThere(visit.ended());
      if (line?.wire.isLost() === true || this.#visit !== opening) {
        return;
      }
      if (this.#options.waitsForNext && !this.#isLeft) {
        this.#openAgain();
        return;
      }
    } catch (error) {
      // Who opens a session hears why it failed. Nobody asked for the next times.
      if (this.#isOpen && !this.#isLeft) {
        this.#options.events.onRefused(error instanceof Error ? error.message : String(error));
      }
    }
    this.#stopListening();
    this.#end.resolve(true);
  }
}
