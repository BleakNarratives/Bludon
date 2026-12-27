import type { UdonEvent } from '@udon/events';
import { RpcTarget } from 'capnweb';
import type { RpcStub } from 'capnweb';

import type { Mark, WatchLink } from './protocol.ts';

/** A guest who does not take the news must not fill the memory. */
const MAX_UNTAKEN = 2000;

/** The news on their way to a guest. */
export class GuestNews extends RpcTarget {
  readonly #link: RpcStub<WatchLink>;
  readonly #onStuck: () => void;
  #untaken = 0;

  public constructor(link: RpcStub<WatchLink>, onStuck: () => void) {
    super();
    this.#link = link;
    this.#onStuck = onStuck;
  }

  public onEvents(events: readonly UdonEvent[], until: Mark): void {
    void this.#send(
      events.flatMap((event) => showToGuest(event) ?? []),
      until,
    );
  }

  async #send(events: readonly UdonEvent[], until: Mark): Promise<void> {
    this.#untaken += 1;
    if (this.#untaken > MAX_UNTAKEN) {
      this.#onStuck();
      return;
    }
    try {
      await this.#link.onEvents(events, until);
    } catch {
      // The guest went, and the end of the connection says so.
    } finally {
      this.#untaken -= 1;
    }
  }
}

/** Leaves out what is about the accounts of the developer, and the notes that are only for them. */
export function showToGuest(event: UdonEvent): UdonEvent | undefined {
  switch (event.type) {
    case 'limits':
    case 'side_note':
    case 'side_note_closed': {
      return undefined;
    }
    case 'model_used': {
      return { ...event, account: null, reason: '' };
    }
    default: {
      return event;
    }
  }
}
