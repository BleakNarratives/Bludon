import { FleetStory, showDropped } from '@udon/events';
import type { UdonEvent } from '@udon/events';

import type { WaitingMessage } from './protocol.ts';

/** Remembers what happened in a session, so that a screen can come later and show all of it. */
export class Story {
  readonly #events: UdonEvent[] = [];
  /** The answers to messages that the agent has not read yet. */
  readonly #answers = new Map<string, UdonEvent>();
  readonly #fleet = new FleetStory();
  #waiting: string[] = [];

  public get events(): readonly UdonEvent[] {
    return [
      ...this.#events,
      ...this.#fleet.news.map((news) => ({ news, type: 'part_news' }) as const),
    ];
  }

  /** The first message of the developer. */
  public get title(): string {
    return showDropped(this.#events.find((event) => event.type === 'user_message')?.text ?? '');
  }

  /** The messages that the agent has not read. */
  public get waiting(): readonly WaitingMessage[] {
    return this.#waiting.map((text) => ({ answer: this.#answers.get(text), text }));
  }

  public say(text: string): void {
    this.#events.push({ text, type: 'user_message' });
  }

  public wait(message: string): void {
    this.#waiting.push(message);
  }

  public forgetWaiting(): void {
    this.#waiting = [];
    this.#answers.clear();
  }

  public add(...events: readonly UdonEvent[]): void {
    for (const event of events) {
      this.#addOne(event);
    }
  }

  #addOne(event: UdonEvent): void {
    if (event.type === 'tool_output' || event.type === 'tool_ended') {
      this.#dropOutput(event.callId);
    }
    const last = this.#events.at(-1);
    if (event.type === 'text' && last?.type === 'text') {
      this.#events[this.#events.length - 1] = { ...event, delta: last.delta + event.delta };
    } else if (event.type === last?.type && (event.type === 'decisions' || event.type === 'flow')) {
      // The new one has all of them.
      this.#events[this.#events.length - 1] = event;
    } else if (event.type === 'part_news') {
      this.#fleet.add(event.news);
    } else if (event.type === 'fleet') {
      this.#addFleet(event);
    } else if (event.type === 'check') {
      this.#addCheck(event);
    } else if (event.type === 'watch_note' && last?.type === 'text') {
      // It must not cut the text in two.
      this.#events.splice(-1, 0, event);
    } else if (event.type === 'message_read') {
      this.#read(event.message);
    } else if (event.type === 'quick_answer' && this.#waiting.includes(event.message)) {
      this.#answers.set(event.message, event);
    } else {
      this.#events.push(event);
    }
  }

  /** Only the newest lines of a command count, and none after its end. */
  #dropOutput(callId: string): void {
    const index = this.#events.findLastIndex(
      (one) => one.type === 'tool_output' && one.callId === callId,
    );
    if (index !== -1) {
      this.#events.splice(index, 1);
    }
  }

  /** What is new about a check stands where the check started. */
  #addCheck(event: Extract<UdonEvent, { type: 'check' }>): void {
    const index = this.#events.findLastIndex(
      (one) => one.type === 'check' && one.check.id === event.check.id,
    );
    this.#events[index === -1 ? this.#events.length : index] = event;
  }

  /** The same fleet again takes the place of the one before. At its end, it stands after the rest. */
  #addFleet(event: Extract<UdonEvent, { type: 'fleet' }>): void {
    this.#fleet.enter(event.fleet);
    const index = this.#events.findLastIndex(
      (one) => one.type === 'fleet' && one.fleet.startedAt === event.fleet.startedAt,
    );
    const old = this.#events[index];
    if (old?.type !== 'fleet') {
      this.#events.push(event);
    } else if (old.fleet.endedAt === null && event.fleet.endedAt !== null) {
      this.#events.splice(index, 1);
      this.#events.push(event);
    } else {
      this.#events[index] = event;
    }
  }

  /** A message stands where the agent read it. */
  #read(message: string): void {
    const index = this.#waiting.indexOf(message);
    if (index !== -1) {
      this.#waiting.splice(index, 1);
    }
    this.say(message);
    const answer = this.#answers.get(message);
    if (answer !== undefined) {
      this.#answers.delete(message);
      this.#events.push(answer);
    }
  }
}
