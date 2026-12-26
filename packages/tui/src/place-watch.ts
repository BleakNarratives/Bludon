import { setTimeout as wait } from 'node:timers/promises';

import type { UdonEvent } from '@udon/events';

import type { Conversation, Place } from './backend.ts';
import type { Connection } from './connection.ts';

const LOOK_MS = 5000;
/** The graph has no space for more. */
const MAX_HISTORY = 100;

/** Knows what the machine of a session has. */
export class PlaceWatch {
  #place: Place | undefined;
  #history: readonly number[] = [];
  #isFollowing = false;

  /** What the machine said last. */
  public get place(): Place | undefined {
    return this.#place;
  }

  /** How busy the CPU was, the newest at the end. */
  public get history(): readonly number[] {
    return this.#history;
  }

  public async look(conversation: Conversation): Promise<Place> {
    const place = await conversation.describePlace();
    this.#place = place;
    const { cpuPercent } = place.sandbox?.machine ?? {};
    if (cpuPercent !== undefined) {
      this.#history = [...this.#history, cpuPercent].slice(-MAX_HISTORY);
    }
    return place;
  }

  /** The recipe starts servers also when no agent works, and only a look opens their ports. */
  public async hear(event: UdonEvent, connection: Connection, isWorking: boolean): Promise<void> {
    if (event.type === 'environment' && event.state === 'ready') {
      await this.glance(connection, isWorking);
    }
  }

  /** Looks once. While an agent works, Udon looks anyway. */
  public async glance(connection: Connection, isWorking: boolean): Promise<void> {
    const conversation = isWorking ? undefined : await connection.findCurrent();
    await Promise.allSettled(conversation === undefined ? [] : [this.look(conversation)]);
  }

  /**
   * Looks again and again while the agent works, and once after it.
   * A machine that nobody asks anything can go to sleep, so Udon does not ask when nobody works.
   */
  public async follow(open: () => Promise<Conversation>, isWorking: () => boolean): Promise<void> {
    if (this.#isFollowing) {
      return;
    }
    this.#isFollowing = true;
    try {
      const conversation = await open();
      let isLast = false;
      while (!isLast) {
        isLast = !isWorking();
        const { sandbox } = await this.look(conversation);
        isLast ||= sandbox === undefined;
        if (!isLast) {
          // A session that closes does not wait for this.
          await wait(LOOK_MS, undefined, { ref: false });
        }
      }
    } catch {
      // The work itself says what is wrong. The next turn looks again.
    } finally {
      this.#isFollowing = false;
    }
  }
}
