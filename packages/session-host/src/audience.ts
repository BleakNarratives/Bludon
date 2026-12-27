import type { Mode, UdonEvent } from '@udon/events';

import { EventLog } from './event-log.ts';
import type { LoggedEvent } from './event-log.ts';
import { OpenQuestion } from './open-question.ts';
import type { AskLink } from './open-question.ts';
import type { Mark, ScreenLink, WatchLink } from './protocol.ts';

/** So long a screen that lost its connection keeps its place. */
export const HOLD_MS = 600_000;

export interface Seat {
  readonly id: string;
  /** The screen comes over a network. When it goes without a word, it may come back. */
  readonly isRemote: boolean;
}

interface Taken {
  readonly seat: Seat;
  /** Missing while the connection is lost. */
  readonly link: ScreenLink | undefined;
  /** It has the story, so it gets the news. */
  readonly hasStory: boolean;
  readonly timer?: Timer;
}

export interface Watcher {
  readonly link: WatchLink;
  readonly mayWrite: boolean;
  readonly name: string;
}

export interface AudienceState {
  readonly isWorking: () => boolean;
  readonly readMode: () => Mode;
  /** The last screen of the developer has gone for good. */
  readonly onEmpty: () => Promise<unknown>;
}

/**
 * All that look at one session. The screens of the developer have a seat each: they get the news
 * and the questions, and the first answer counts. The guests get only the news.
 */
export class Audience {
  readonly #log = new EventLog();
  readonly #state: AudienceState;
  readonly #seats = new Map<string, Taken>();
  readonly #watchers = new Set<Watcher>();
  readonly #questions = new Map<number, Pick<OpenQuestion, 'ask' | 'giveUp'>>();
  #present = '';
  /** All seats as one screen. It is another one after nobody was there. */
  #screen: ScreenLink | undefined;

  public constructor(state: AudienceState) {
    this.#state = state;
  }

  /** Missing when no screen of the developer is there, and none can come back. */
  public get screen(): ScreenLink | undefined {
    return this.#screen;
  }

  /** So many screens of the developer have a connection now. */
  public get size(): number {
    return this.#findLinks().length;
  }

  public get mark(): Mark {
    return this.#log.mark;
  }

  /** `hasStory` is false for a screen that gets the earlier events first, with `catchUp`. */
  public sit(seat: Seat, link: ScreenLink, hasStory: boolean): void {
    clearTimeout(this.#seats.get(seat.id)?.timer);
    this.#seats.set(seat.id, { hasStory, link, seat });
    this.#screen ??= this.#createScreen();
    for (const question of this.#questions.values()) {
      question.ask(link);
    }
  }

  /**
   * Gives a screen what it missed, or the whole story. Gives true when it starts over. Nothing can
   * come between this and the news.
   */
  public catchUp(
    seat: Seat,
    seen: Mark | undefined,
    readStory: () => readonly UdonEvent[],
  ): boolean {
    const taken = this.#seats.get(seat.id);
    const missed = seen && this.#log.readAfter(seen, seat.id);
    taken?.link?.onEvents(missed ?? readStory(), this.mark);
    if (taken !== undefined) {
      this.#seats.set(seat.id, { ...taken, hasStory: true });
    }
    this.#present = '';
    this.tellPresent();
    return missed === undefined;
  }

  /** The screen left. Another connection can have its seat already. */
  public leave(seat: Seat, link: ScreenLink): void {
    if (this.#seats.get(seat.id)?.link === link) {
      this.#clear(seat);
    }
  }

  /** The connection broke. A screen from the network keeps its seat for a while. */
  public lose(seat: Seat, link: ScreenLink): void {
    if (!seat.isRemote || this.#seats.get(seat.id)?.link !== link) {
      this.leave(seat, link);
      return;
    }
    const timer = setTimeout(() => {
      this.#clear(seat);
    }, HOLD_MS);
    this.#seats.set(seat.id, { hasStory: false, link: undefined, seat, timer });
    this.tellPresent();
  }

  /** Another screen of the developer is there too. */
  public hasOthers(seat: Seat): boolean {
    return this.#seats.values().some((taken) => taken.seat.id !== seat.id && taken.link);
  }

  public watch(watcher: Watcher, seen: Mark | undefined, story: readonly UdonEvent[]): boolean {
    const missed = seen && this.#log.readAfter(seen, watcher.name);
    watcher.link.onEvents(missed ?? story, this.mark);
    this.#watchers.add(watcher);
    this.#present = '';
    this.tellPresent();
    return missed === undefined;
  }

  public unwatch(watcher: Watcher): void {
    this.#watchers.delete(watcher);
    this.tellPresent();
  }

  /** Tells all of them. `from` names who said it, because their screen shows it already. */
  public tell(event: UdonEvent, from?: string): void {
    const logged = this.#log.add(event, from);
    for (const { hasStory, link, seat } of this.#seats.values()) {
      if (hasStory && link !== undefined) {
        this.#send(link, logged, seat.id);
      }
    }
    for (const { link, name } of this.#watchers) {
      this.#send(link, logged, name);
    }
  }

  /** Says who is here and what counts, when that is new. */
  public tellPresent(): void {
    const { isWorking, readMode } = this.#state;
    const guests = [...this.#watchers].map(({ mayWrite, name }) => ({ mayWrite, name }));
    const event = {
      guests,
      isWorking: isWorking(),
      mode: readMode(),
      screens: this.size,
      type: 'present',
    } as const;
    const text = JSON.stringify(event);
    if (text !== this.#present) {
      this.#present = text;
      this.tell(event);
    }
  }

  /** The session ends, so no lost screen comes back. */
  public close(): void {
    for (const { timer } of this.#seats.values()) {
      clearTimeout(timer);
    }
  }

  #send(link: WatchLink, { event, from, number }: LoggedEvent, seat: string): void {
    link.onEvents(from === seat ? [] : [event], { event: number, story: this.mark.story });
  }

  #clear({ id }: Seat): void {
    clearTimeout(this.#seats.get(id)?.timer);
    this.#seats.delete(id);
    if (this.#seats.size > 0) {
      this.tellPresent();
      return;
    }
    this.#screen = undefined;
    void this.#leaveAlone();
  }

  /** The session gets ready to work alone, and then its questions find out that nobody is there. */
  async #leaveAlone(): Promise<void> {
    const questions = [...this.#questions.values()];
    await this.#state.onEmpty();
    for (const question of questions) {
      question.giveUp();
    }
  }

  #findLinks(): readonly ScreenLink[] {
    return [...this.#seats.values()].flatMap(({ link }) => link ?? []);
  }

  /** Waits also when each connection is lost, until a screen comes back or its time is over. */
  async #ask<Said>(key: number, ask: AskLink<Said>): Promise<Said> {
    const question = new OpenQuestion(key, ask, (link) => this.#findLinks().includes(link));
    this.#questions.set(key, question);
    for (const link of this.#findLinks()) {
      question.ask(link);
    }
    try {
      return await question.answer;
    } finally {
      this.#questions.delete(key);
    }
  }

  #createScreen(): ScreenLink {
    return {
      allowCall: async (question, key) =>
        this.#ask(key, async (link) => link.allowCall(question, key)),
      allowRecipe: async (question, key) =>
        this.#ask(key, async (link) => link.allowRecipe(question, key)),
      allowRemote: async (place, key) =>
        this.#ask(key, async (link) => link.allowRemote(place, key)),
      askValue: async (name, key) => this.#ask(key, async (link) => link.askValue(name, key)),
      onEvents: (events) => {
        for (const event of events) {
          this.tell(event);
        }
      },
      onStep: (step) => {
        for (const link of this.#findLinks()) {
          link.onStep(step);
        }
      },
      takeBack: (key) => {
        this.#questions.get(key)?.giveUp();
      },
    };
  }
}
