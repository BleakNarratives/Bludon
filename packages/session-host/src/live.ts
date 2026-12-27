import { readAuthor } from '@udon/events';
import type { Mode, UdonEvent } from '@udon/events';

import { Asking } from './asking.ts';
import { Audience } from './audience.ts';
import type { Seat, Watcher } from './audience.ts';
import { Background } from './background.ts';
import type { BackgroundLimits } from './background.ts';
import { closeSession } from './close-session.ts';
import { LiveWork } from './live-work.ts';
import { createOnceCalls } from './once.ts';
import type { Hooks, OnNotice, OpenHosted } from './open-hosted.ts';
import type {
  Closing,
  Mark,
  OpenedSession,
  ScreenLink,
  SessionStatus,
  WantedSession,
} from './protocol.ts';
import { Story } from './story.ts';

/**
 * One session that lives without a screen. It ends when no screen is there and nothing is left to
 * do, so no process stays without a reason.
 */
export class LiveSession {
  public readonly asking: Asking;
  public readonly once = createOnceCalls();
  public readonly work: LiveWork;
  readonly #background: Background;
  readonly #story = new Story();
  readonly #audience: Audience;
  readonly #end = Promise.withResolvers<boolean>();
  #closing: Promise<void> | undefined;
  /** Settles when the session goes on without a screen, or has closed. */
  #leaving: Promise<boolean> | undefined;

  public constructor(open: OpenHosted, limits: BackgroundLimits, onNotice: OnNotice) {
    this.#background = new Background(limits, {
      onLimit: () => {
        void this.work.stopAtLimit(limits.minutes);
      },
      onNotice: (state) => {
        onNotice(state, this.#story.title);
      },
    });
    this.#audience = new Audience({
      isWorking: () => this.work.isWorking,
      onEmpty: () => {
        this.#leaving = this.work.goOnAlone();
      },
      readMode: () => this.asking.mode,
    });
    this.asking = new Asking({
      background: this.#background,
      findScreen: () => this.#audience.screen,
      mayGoOn: async () => this.work.mayGoOn(),
    });
    this.work = new LiveWork({
      asking: this.asking,
      audience: this.#audience,
      background: this.#background,
      close: async () => this.close(),
      createHooks: () => this.#createHooks(),
      isClosing: () => this.#closing !== undefined,
      open,
      story: this.#story,
    });
  }

  /** Settles when the session has closed. */
  public get ended(): Promise<boolean> {
    return this.#end.promise;
  }

  public get status(): SessionStatus {
    return {
      hasScreen: this.#audience.size > 0,
      isClosing: this.#closing !== undefined,
      isWaiting: this.#background.isWaiting,
      isWorking: this.work.turn !== undefined,
      question: this.#audience.size === 0 ? this.asking.waiting : undefined,
      title: this.#story.title,
    };
  }

  /** A screen came at least once. */
  public get isUsed(): boolean {
    return this.work.opening !== undefined;
  }

  /** The first screen opens the session, and each other one joins it. */
  public async open(
    wanted: WantedSession,
    screen: ScreenLink,
    { seat, seen }: { readonly seat: Seat; readonly seen?: Mark | undefined },
  ): Promise<Closing | OpenedSession> {
    if (this.#closing !== undefined) {
      return { isClosing: true };
    }
    const isFirst = this.#audience.screen === undefined;
    if (this.isUsed) {
      if (!isFirst && wanted.moveTo !== undefined) {
        throw new Error('This session is open on another screen too. Close it there to move it.');
      }
      this.#audience.sit(seat, screen, false);
      return this.#join(seat, { isFirst, mode: wanted.mode, seen });
    }
    this.#audience.sit(seat, screen, true);
    this.asking.setMode(wanted.mode);
    try {
      const { history, id, stopReason } = await this.work.open(wanted);
      this.#story.add(...history);
      if (history.some((event) => isPersonWord(event))) {
        this.asking.hearGuest();
      }
      this.#audience.tellPresent();
      return { ...this.#describe(id), history, startsOver: true, stopReason };
    } catch (error) {
      this.#end.resolve(true);
      throw error;
    }
  }

  /** The developer chose what the agents may do, on one of their screens. */
  public setMode(mode: Mode): void {
    this.asking.setMode(mode);
    this.#audience.tellPresent();
  }

  /** A guest looks at the work. Nothing opens or goes on for them. */
  public async watch(watcher: Watcher, seen: Mark | undefined): Promise<OpenedSession> {
    const { id } = await this.work.use();
    const startsOver = this.#audience.watch(watcher, seen, this.#story.events);
    return { ...this.#describe(id), history: [], startsOver, stopReason: undefined };
  }

  public unwatch(watcher: Watcher): void {
    this.#audience.unwatch(watcher);
  }

  /** A message with the signature of a guest. The developer says yes to each step from now on. */
  public async sendAsGuest(message: string): Promise<void> {
    await this.work.use();
    if (this.#closing !== undefined) {
      throw new Error('This session closes now.');
    }
    this.asking.hearGuest();
    this.#audience.tellPresent();
    // The end of the turn is in the news.
    await this.work.start(message);
  }

  /** Sends a message and leaves, so the agent works without a screen from the start. */
  public async sendAway(message: string, seat: Seat, screen: ScreenLink): Promise<void> {
    await this.work.start(message, seat.id);
    await this.leave(seat, screen);
  }

  /** The screen went, or its terminal was closed. Gives true when the work goes on. */
  public async leave(seat: Seat, screen: ScreenLink): Promise<boolean> {
    this.#audience.leave(seat, screen);
    if (this.#audience.screen !== undefined) {
      return true;
    }
    return this.#leaving ?? this.#closing === undefined;
  }

  /** The connection broke, and nobody said that they leave. */
  public lose(seat: Seat, screen: ScreenLink): void {
    this.#audience.lose(seat, screen);
  }

  public hasOthers(seat: Seat): boolean {
    return this.#audience.hasOthers(seat);
  }

  /** After a stop that the developer wanted, the list of the agents keeps the session. */
  public async close(isOwnStop = false): Promise<void> {
    this.#closing ??= this.#closeAll(isOwnStop && this.work.isWorking);
    await this.#closing;
  }

  /** The developer is back, or looks from another screen too. */
  async #join(
    seat: Seat,
    {
      isFirst,
      mode,
      seen,
    }: { readonly isFirst: boolean; readonly mode: Mode; readonly seen: Mark | undefined },
  ): Promise<OpenedSession> {
    this.#background.stop(true);
    const { id, noteAway } = await this.work.use();
    noteAway(null);
    if (isFirst && !this.asking.hasGuestWords) {
      this.asking.setMode(mode);
    }
    const startsOver = this.#audience.catchUp(seat, seen, () => this.#story.events);
    this.asking.moveToScreen();
    return { ...this.#describe(id), history: [], startsOver, stopReason: undefined };
  }

  async #closeAll(isOwnStop: boolean): Promise<void> {
    this.asking.close();
    this.#audience.close();
    this.#background.stop(false);
    await this.work.moving;
    await closeSession(this.work.opening, { isOwnStop, isWorking: this.work.turn !== undefined });
    this.#end.resolve(true);
  }

  #describe(id: string): Omit<OpenedSession, 'history' | 'startsOver' | 'stopReason'> {
    return { id, isWorking: this.work.isWorking, waiting: this.#story.waiting };
  }

  #createHooks(): Hooks {
    return {
      ...this.asking.createHooks(),
      mayGoOn: async () => this.work.mayGoOn(),
      onEvent: (event: UdonEvent) => {
        if (this.work.moving !== undefined && event.type === 'turn_ended') {
          // The work goes on in another folder, so it did not end.
          return;
        }
        this.#story.add(event);
        this.#audience.tell(event);
      },
      onStep: (step) => {
        this.#audience.screen?.onStep(step);
      },
    };
  }
}

/** The agent still has these words, so the developer decides again how much it may do alone. */
function isPersonWord(event: UdonEvent): boolean {
  return event.type === 'user_message' && readAuthor(event.text).isPerson === true;
}
