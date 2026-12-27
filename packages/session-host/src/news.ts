import type { UdonEvent } from '@udon/events';

import type { Mark } from './protocol.ts';

export interface NewsEvents {
  readonly onEvent: (event: UdonEvent) => void;
  /** The connection to the server broke. The work goes on there. */
  readonly onLost: () => void;
  /** The server does not let this screen in again, and says why. */
  readonly onRefused: (reason: string) => void;
  /** The screen forgets what it shows when `startsOver` is true, and shows `events`. */
  readonly onBack: (events: readonly UdonEvent[], startsOver: boolean) => void;
}

/** Takes the news, and holds them back while the session opens again. */
export class News {
  readonly #events: NewsEvents;
  #held: UdonEvent[] | undefined;
  /** The first one of this connection in `#held`. The ones before came just before it broke. */
  #first = 0;
  #mark: Mark | undefined;

  public constructor(events: NewsEvents) {
    this.#events = events;
  }

  public get mark(): Mark | undefined {
    return this.#mark;
  }

  public hold(): void {
    this.#held ??= [];
    this.#first = this.#held.length;
  }

  public release(history: readonly UdonEvent[], startsOver: boolean): void {
    const held = this.#held ?? [];
    const events = [...history, ...(startsOver ? held.slice(this.#first) : held)];
    this.#held = undefined;
    this.#events.onBack(events, startsOver);
  }

  public take(events: readonly UdonEvent[], mark: Mark): void {
    this.#mark = mark;
    if (this.#held !== undefined) {
      this.#held.push(...events);
      return;
    }
    for (const event of events) {
      this.#events.onEvent(event);
    }
  }
}
