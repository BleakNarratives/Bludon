import { clean } from '@udon/events';
import type { Outcome, UdonEvent } from '@udon/events';

export interface Call {
  readonly target: string;
  readonly output: string;
}

export interface Message {
  readonly kind: 'message';
  readonly text: string;
  /** Udon works and has not read the message yet. */
  readonly isWaiting: boolean;
  /** The developer said it while Udon worked. */
  readonly isAside: boolean;
  /** What Udon said at once, while it worked. */
  readonly quickAnswer?: string;
}

export interface Answer {
  readonly kind: 'answer';
  readonly text: string;
  readonly isComplete: boolean;
}

/** One thing that Udon did. Several files that it reads one after the other are one thing. */
export interface Action {
  readonly kind: 'action';
  readonly tool: string;
  readonly calls: readonly Call[];
  /** `stopped` means that the developer stopped it. */
  readonly state: 'failed' | 'ok' | 'runs' | 'stopped';
}

export interface Note {
  readonly kind: 'note';
  readonly text: string;
  readonly isProblem: boolean;
}

export type Item = Action | Answer | Message | Note;

/** What the status labels show. A part is missing until somebody names it. */
export interface Facts {
  readonly model?: { readonly id: string; readonly name: string };
  readonly contextPercent?: number;
  readonly sessionPercent?: number;
  readonly weekPercent?: number;
}

export interface LiveCall {
  readonly tool: string;
  readonly target: string;
}

type EventOf<T extends UdonEvent['type']> = Extract<UdonEvent, { type: T }>;

/** The session as a list of things to show. It changes with each event. */
export class Transcript {
  readonly #items: Item[] = [];
  /** The place in the list of each call that runs. */
  readonly #running = new Map<string, { readonly index: number; readonly target: string }>();
  #facts: Facts = {};
  #lastOutcome: Outcome | undefined;

  public get items(): readonly Item[] {
    return this.#items;
  }

  public get facts(): Facts {
    return this.#facts;
  }

  public get lastOutcome(): Outcome | undefined {
    return this.#lastOutcome;
  }

  /** The call that started last and still runs. */
  public get live(): LiveCall | undefined {
    const call = [...this.#running.values()].at(-1);
    const item = this.#items[call?.index ?? -1];
    return call !== undefined && item?.kind === 'action'
      ? { target: call.target, tool: item.tool }
      : undefined;
  }

  /** Udon has not read the last message yet. */
  public get hasWaiting(): boolean {
    return this.#items.some((item) => waits(item));
  }

  /** The place of the last thing before the messages that wait. */
  get #lastIndex(): number {
    return this.#items.findLastIndex((item) => !waits(item));
  }

  /** The messages that wait go back to the developer. */
  public dropWaiting(): void {
    this.#items.length = this.#lastIndex + 1;
  }

  public say(text: string, isWaiting: boolean): void {
    this.#items.push({ isAside: isWaiting, isWaiting, kind: 'message', text: clean(text) });
  }

  /** The developer chose another model. */
  public setModel(model: NonNullable<Facts['model']>): void {
    this.#facts = { ...this.#facts, model };
  }

  public note(text: string, isProblem = false): void {
    this.#add({ isProblem, kind: 'note', text: clean(text) });
  }

  public apply(event: UdonEvent): void {
    switch (event.type) {
      case 'leftover_command':
      case 'retrying': {
        this.note(describeNews(event));
        break;
      }
      case 'user_message': {
        this.say(event.text, false);
        break;
      }
      case 'message_read':
      case 'quick_answer': {
        this.#updateAside(event);
        break;
      }
      case 'text': {
        this.#addText(event.delta);
        break;
      }
      case 'text_ended': {
        this.#endText();
        break;
      }
      case 'tool_started': {
        this.#startCall(event);
        break;
      }
      case 'tool_ended': {
        this.#endCall(event);
        break;
      }
      case 'context':
      case 'limits':
      case 'session_opened': {
        this.#facts = { ...this.#facts, ...readFacts(event) };
        break;
      }
      case 'turn_ended': {
        this.#endTurn(event);
        break;
      }
    }
  }

  /** Adds what Udon does or says. The messages that wait stay at the end, so they never cut it in two. */
  #add(item: Item): number {
    const index = this.#lastIndex + 1;
    this.#items.splice(index, 0, item);
    return index;
  }

  #updateAside(event: EventOf<'message_read' | 'quick_answer'>): void {
    const said = clean(event.message);
    const isSame = (item: Item): boolean => item.kind === 'message' && item.text === said;
    // The agent reads the oldest message first.
    const waiting = this.#items.findIndex((item) => isSame(item) && waits(item));
    const index = waiting === -1 ? this.#items.findLastIndex((item) => isSame(item)) : waiting;
    const item = this.#items[index];
    if (item?.kind === 'message') {
      this.#items[index] =
        event.type === 'message_read'
          ? { ...item, isWaiting: false }
          : { ...item, isAside: true, quickAnswer: clean(event.text) };
    }
  }

  #addText(delta: string): void {
    const index = this.#lastIndex;
    const last = this.#items[index];
    if (last?.kind === 'answer' && !last.isComplete) {
      this.#items[index] = { ...last, text: last.text + clean(delta) };
      return;
    }
    this.#add({ isComplete: false, kind: 'answer', text: clean(delta) });
  }

  #endText(): void {
    const index = this.#items.findLastIndex((item) => item.kind === 'answer');
    const item = this.#items[index];
    if (item?.kind === 'answer') {
      this.#items[index] = { ...item, isComplete: true };
    }
  }

  #startCall({ callId, target, tool }: EventOf<'tool_started'>): void {
    this.#lastOutcome = undefined;
    let index = this.#lastIndex;
    const last = this.#items[index];
    const canJoin = tool === 'read' && last?.kind === 'action' && last.tool === 'read';
    if (canJoin && last.state !== 'failed') {
      this.#items[index] = { ...last, state: 'runs' };
    } else {
      index = this.#add({ calls: [], kind: 'action', state: 'runs', tool });
    }
    this.#running.set(callId, { index, target: clean(target) });
  }

  #endCall({ callId, ok, output }: EventOf<'tool_ended'>): void {
    const call = this.#running.get(callId);
    this.#running.delete(callId);
    const item = this.#items[call?.index ?? -1];
    if (call === undefined || item?.kind !== 'action') {
      return;
    }
    const isBusy = this.#running.values().some(({ index }) => index === call.index);
    const good = isBusy ? 'runs' : 'ok';
    this.#items[call.index] = {
      ...item,
      calls: [...item.calls, { output: clean(output), target: call.target }],
      state: ok && item.state !== 'failed' ? good : readFailure(output),
    };
  }

  #endTurn({ outcome, reason }: EventOf<'turn_ended'>): void {
    // A message that waits is the next thing that Udon does, also after a stop.
    const goesOn = this.hasWaiting;
    this.#endAsides();
    this.#endText();
    this.#running.clear();
    this.#lastOutcome = outcome;
    if (outcome === 'failed') {
      this.note(reason ?? 'Udon stopped, and nobody said why.', true);
    }
    if (outcome === 'aborted' && !goesOn) {
      this.note('Stopped. Write to go on.');
    }
  }

  /** A message that nobody has read starts the next turn, so it is no aside without an answer. */
  #endAsides(): void {
    for (const [index, item] of this.#items.entries()) {
      if (item.kind === 'message' && item.isWaiting) {
        this.#items[index] = {
          ...item,
          isAside: item.quickAnswer !== undefined,
          isWaiting: false,
        };
      }
    }
  }
}

function waits(item: Item): boolean {
  return item.kind === 'message' && item.isWaiting;
}

function describeNews(event: EventOf<'leftover_command' | 'retrying'>): string {
  if (event.type === 'retrying') {
    return `Trying again (${event.attempt}): ${event.reason}`;
  }
  const what =
    event.state === 'stopped'
      ? 'Stopped a command that was still running'
      : 'Lost the result of a command';
  return `${what}: ${event.command}`;
}

/** The command tool ends its output with this when the turn was stopped. */
function readFailure(output: string): Action['state'] {
  return output.trimEnd().endsWith('[aborted]') ? 'stopped' : 'failed';
}

function readFacts(event: EventOf<'context' | 'limits' | 'session_opened'>): Facts {
  switch (event.type) {
    case 'session_opened': {
      return { model: { id: event.model, name: event.modelName } };
    }
    case 'context': {
      return event.percent === null ? {} : { contextPercent: event.percent };
    }
    case 'limits': {
      const { sessionPercent, weekPercent } = event;
      return {
        ...(sessionPercent !== undefined && { sessionPercent }),
        ...(weekPercent !== undefined && { weekPercent }),
      };
    }
  }
}
