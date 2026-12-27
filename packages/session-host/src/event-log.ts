import type { UdonEvent } from '@udon/events';

import type { Mark } from './protocol.ts';

/** A screen that missed more gets the whole story. */
const MAX_EVENTS = 5000;

export interface LoggedEvent {
  readonly event: UdonEvent;
  readonly number: number;
  /** The seat of the screen that said it, and that shows it already. */
  readonly from: string | undefined;
}

/** Gives each event a number, so that a screen that lost its connection goes on after its last one. */
export class EventLog {
  /** The numbers start again with each process, so a number counts only together with this. */
  readonly #story: string = crypto.randomUUID();
  readonly #events: LoggedEvent[] = [];
  #last = 0;

  /** The last event until now. */
  public get mark(): Mark {
    return { event: this.#last, story: this.#story };
  }

  public add(event: UdonEvent, from?: string): LoggedEvent {
    this.#last += 1;
    const logged = { event, from, number: this.#last };
    this.#events.push(logged);
    if (this.#events.length > MAX_EVENTS) {
      this.#events.shift();
    }
    return logged;
  }

  /** What a screen missed. Nothing when this log does not know it any more. */
  public readAfter({ event, story }: Mark, seat: string): readonly UdonEvent[] | undefined {
    const first = this.#events[0]?.number ?? this.#last + 1;
    if (story !== this.#story || event > this.#last || event < first - 1) {
      return undefined;
    }
    return this.#events
      .filter(({ from, number }) => number > event && from !== seat)
      .map((logged) => logged.event);
  }
}
