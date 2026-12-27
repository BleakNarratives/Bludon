import type { AgentSession } from '@earendil-works/pi-coding-agent';
import type { PartNews, UdonEvent } from '@udon/events';

import { AgentStream } from './agent-stream.ts';
import type { StreamPart } from './agent-stream.ts';

/** A model writes many words in a second, and nobody can see each one. */
const PAUSE_MS = 80;

interface Told {
  readonly piece: number;
  /** What the screens have. */
  text: string;
  wasOpen: boolean;
}

/** Tells the screens what one agent of a fleet does, while it does it. */
export class FleetTeller {
  readonly #name: string;
  readonly #folder: string;
  readonly #onEvent: (event: UdonEvent) => void;
  readonly #told = new Map<StreamPart, Told>();
  readonly #news = new Set<StreamPart>();
  #stream: AgentStream | undefined;
  #timer: Timer | undefined;
  #count = 0;

  public constructor(name: string, folder: string, onEvent: (event: UdonEvent) => void) {
    this.#name = name;
    this.#folder = folder;
    this.#onEvent = onEvent;
  }

  public follow(pi: AgentSession): AgentStream {
    this.#stream = new AgentStream(pi);
    this.#stream.listen((part) => {
      if (part.kind === 'udon') {
        // It is what the lead said, with much around it.
        return;
      }
      this.#news.add(part);
      this.#timer ??= setTimeout(() => {
        this.flush();
      }, PAUSE_MS);
    });
    return this.#stream;
  }

  /** The developer wrote this to an agent that works. It shows when the agent reads it. */
  public expect(text: string): void {
    this.#stream?.expect(text);
  }

  /** Somebody told this agent what to do next. */
  public addOrder(text: string, kind: 'developer' | 'lead'): void {
    this.flush();
    this.#tell({ isOpen: false, keep: 0, kind, piece: this.#count, text });
    this.#count += 1;
  }

  /** Tells all that is new now. */
  public flush(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    for (const part of this.#news) {
      this.#show(part);
    }
    this.#news.clear();
  }

  public close(): void {
    this.flush();
    this.#stream?.close();
  }

  #show(part: StreamPart): void {
    const { isOpen, kind } = part;
    if (kind === 'udon') {
      return;
    }
    const text = this.#shorten(part.text);
    const told = this.#told.get(part) ?? this.#start(part);
    if (text === told.text && isOpen === told.wasOpen) {
      return;
    }
    const keep = countSame(told.text, text);
    this.#tell({ isOpen, keep, kind, piece: told.piece, text: text.slice(keep) });
    told.text = text;
    told.wasOpen = isOpen;
    if (!isOpen) {
      this.#told.delete(part);
    }
  }

  /** All agents work in this folder, so its name says nothing. */
  #shorten(text: string): string {
    const folder = this.#folder;
    return text.replaceAll(`cd ${folder} && `, '').replaceAll(`${folder}/`, '');
  }

  #start(part: StreamPart): Told {
    const told = { piece: this.#count, text: '', wasOpen: true };
    this.#count += 1;
    this.#told.set(part, told);
    return told;
  }

  #tell(news: Omit<PartNews, 'part'>): void {
    this.#onEvent({ news: { ...news, part: this.#name }, type: 'part_news' });
  }
}

/** How many characters at the start are the same. */
function countSame(before: string, now: string): number {
  if (now.startsWith(before)) {
    return before.length;
  }
  let count = 0;
  while (count < before.length && before[count] === now[count]) {
    count += 1;
  }
  return count;
}
