import { FleetStory } from '@udon/events';
import type { Piece, UdonEvent } from '@udon/events';

/** The lead is the agent of the chat, so it has no part. No part has this name. */
export const LEAD = '';

interface Pulse {
  /** What it wrote since somebody looked. */
  readonly chars: number;
  /** When it did something the last time. */
  readonly at: number;
}

/** What the agents of a fleet do, and how fast each one writes. */
export class FleetWatch {
  readonly #story = new FleetStory();
  readonly #pulses = new Map<string, Pulse>();

  public follow(event: UdonEvent): void {
    if (event.type === 'fleet') {
      this.#story.enter(event.fleet);
    } else if (event.type === 'part_news') {
      this.#story.add(event.news);
      this.#beat(event.news.part, event.news.text.length);
    } else if (event.type === 'text') {
      this.#beat(LEAD, event.delta.length);
    } else if (event.type === 'tool_started' || event.type === 'tool_ended') {
      this.#beat(LEAD, 0);
    }
  }

  public read(part: string): readonly Piece[] {
    return this.#story.read(part);
  }

  /** How much an agent wrote since the last call. */
  public takeChars(part: string): number {
    const pulse = this.#pulses.get(part);
    if (pulse === undefined || pulse.chars === 0) {
      return 0;
    }
    this.#pulses.set(part, { ...pulse, chars: 0 });
    return pulse.chars;
  }

  /** For how long an agent did nothing that somebody could see. */
  public readSilence(part: string, now: number): number {
    return now - (this.#pulses.get(part)?.at ?? now);
  }

  #beat(part: string, chars: number): void {
    const before = this.#pulses.get(part)?.chars ?? 0;
    this.#pulses.set(part, { at: Date.now(), chars: before + chars });
  }
}
