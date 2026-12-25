import { describePause } from '@udon/events';
import type { Outcome, UdonEvent } from '@udon/events';
import type { UdonSession } from '@udon/session';

const RETRY_MS = 250;
const MINUTE_MS = 60_000;

export interface BackgroundLimits {
  /** So many sessions of this computer work without a screen at the same time. */
  readonly atOnce: number;
  /** So long a session works without a screen. The time that it waits does not count. */
  readonly minutes: number;
}

/** Holds the limits of one session while it has no screen. */
export class Background {
  readonly #limits: BackgroundLimits;
  readonly #onLimit: () => void;
  /** Settles when the agent may take its next step. Missing while a screen is there. */
  #turn: PromiseWithResolvers<boolean> | undefined;
  #place: Disposable | undefined;
  #timer: Timer | undefined;

  public constructor(limits: BackgroundLimits, onLimit: () => void) {
    this.#limits = limits;
    this.#onLimit = onLimit;
  }

  /** Too many others work now, so the agent waits before its next step. */
  public get isWaiting(): boolean {
    return this.#turn !== undefined && this.#place === undefined;
  }

  /** The screen went. */
  public start(session: UdonSession): void {
    if (this.#turn === undefined) {
      const turn = Promise.withResolvers<boolean>();
      this.#turn = turn;
      void this.#takePlace(session, turn);
    }
  }

  /** A screen came, or the session closes. Then the step that waits does not happen. */
  public stop(goesOn: boolean): void {
    clearTimeout(this.#timer);
    this.#place?.[Symbol.dispose]();
    this.#place = undefined;
    this.#turn?.resolve(goesOn);
    this.#turn = undefined;
  }

  /** The agent asks before each step. Gives false when the step must not happen. */
  public async mayGoOn(): Promise<boolean> {
    return this.#turn?.promise ?? true;
  }

  async #takePlace(session: UdonSession, turn: PromiseWithResolvers<boolean>): Promise<void> {
    while (this.#turn === turn) {
      this.#place = session.takeBackgroundPlace(this.#limits.atOnce);
      if (this.#place !== undefined) {
        this.#timer = setTimeout(this.#onLimit, this.#limits.minutes * MINUTE_MS);
        turn.resolve(true);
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
