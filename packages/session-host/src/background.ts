import { describePause } from '@udon/events';
import type { NoticeState, Outcome, UdonEvent } from '@udon/events';
import type { UdonSession } from '@udon/session';

const RETRY_MS = 250;
const MINUTE_MS = 60_000;

export interface BackgroundLimits {
  /** So many sessions of this computer work without a screen at the same time. */
  readonly atOnce: number;
  /** So long a session works without a screen. The time that it waits does not count. */
  readonly minutes: number;
}

export interface BackgroundEvents {
  readonly onLimit: () => void;
  /** Nobody looks, and the session needs the developer or is done. */
  readonly onNotice: (state: NoticeState) => void;
}

/** Holds the limits of one session while it has no screen. */
export class Background {
  readonly #limits: BackgroundLimits;
  readonly #events: BackgroundEvents;
  #session: UdonSession | undefined;
  /** Settles when the agent may take its next step. Missing while a screen is there. */
  #turn: PromiseWithResolvers<boolean> | undefined;
  #place: Disposable | undefined;
  #timer: Timer | undefined;
  /** The search for a place that counts now. An older one ends. */
  #search: object | undefined;

  public constructor(limits: BackgroundLimits, events: BackgroundEvents) {
    this.#limits = limits;
    this.#events = events;
  }

  /** Too many others work now, so the agent waits before its next step. */
  public get isWaiting(): boolean {
    return this.#turn !== undefined && this.#place === undefined;
  }

  /** The screen went. */
  public start(session: UdonSession): void {
    if (this.#turn === undefined) {
      this.#session = session;
      this.#turn = Promise.withResolvers<boolean>();
      void this.#takePlace(session);
    }
  }

  /** The agent waits for the developer, so another session gets the place, and no time counts. */
  public rest(): void {
    if (this.#search !== undefined) {
      this.#events.onNotice('blocked');
    }
    if (this.#place !== undefined) {
      this.#turn = Promise.withResolvers<boolean>();
    }
    this.#giveBack();
  }

  /** The developer answered. */
  public wake(): void {
    if (this.#turn !== undefined && this.#search === undefined && this.#session !== undefined) {
      void this.#takePlace(this.#session);
    }
  }

  /** A screen came, or the session closes. Then the step that waits does not happen. */
  public stop(goesOn: boolean): void {
    this.#giveBack();
    this.#turn?.resolve(goesOn);
    this.#turn = undefined;
  }

  /** The work ended, and no message waits. The developer knows of a stop, because they wanted it. */
  public end(outcome: Outcome, events: readonly UdonEvent[]): void {
    this.stop(false);
    if (outcome === 'done') {
      this.#events.onNotice(describePause(events) === undefined ? 'done' : 'blocked');
    } else if (outcome === 'failed') {
      this.#events.onNotice('error');
    }
  }

  /** The agent asks before each step. Gives false when the step must not happen. */
  public async mayGoOn(): Promise<boolean> {
    return this.#turn?.promise ?? true;
  }

  #giveBack(): void {
    clearTimeout(this.#timer);
    this.#search = undefined;
    this.#place?.[Symbol.dispose]();
    this.#place = undefined;
  }

  async #takePlace(session: UdonSession): Promise<void> {
    const search = {};
    this.#search = search;
    while (this.#search === search) {
      this.#place = session.takeBackgroundPlace(this.#limits.atOnce);
      if (this.#place !== undefined) {
        this.#timer = setTimeout(() => {
          this.#events.onNotice('blocked');
          this.#events.onLimit();
        }, this.#limits.minutes * MINUTE_MS);
        this.#turn?.resolve(true);
        return;
      }
      await Bun.sleep(RETRY_MS);
    }
  }
}

export function describeLimit(minutes: number): string {
  const time = `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
  return `Udon stopped this session after ${time} without you, in the middle of its work.`;
}

/** The developer did not see the end, so the list of the agents tells them. */
export function noteEnd(
  session: UdonSession,
  outcome: Outcome,
  events: readonly UdonEvent[],
): void {
  if (outcome === 'aborted') {
    return;
  }
  session.noteAway('ready');
  const pause = describePause(events);
  if (outcome === 'done' && pause !== undefined) {
    session.noteStop(pause);
  }
  if (outcome === 'failed') {
    const end = events.findLast((event) => event.type === 'turn_ended');
    session.noteStop(`This session could not finish its work. ${end?.reason ?? ''}`.trim());
  }
}
