import { clean } from '@udon/events';
import type { FileQuestion, Outcome, UdonEvent } from '@udon/events';

import { readFacts } from './facts.ts';
import type { Facts } from './facts.ts';
import type { Action, Item } from './items.ts';
import { describeNews } from './news.ts';
import type { News } from './news.ts';
import { findRunningStep, stopSteps } from './steps.ts';

export type { Action, Answer, Call, Item, Message, Note } from './items.ts';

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
  #folder: string | undefined;
  #lastOutcome: Outcome | undefined;
  #questions: readonly FileQuestion[] = [];

  public get items(): readonly Item[] {
    return this.#items;
  }

  public get facts(): Facts {
    return this.#facts;
  }

  public get lastOutcome(): Outcome | undefined {
    return this.#lastOutcome;
  }

  /** The files that wait for the developer. */
  public get questions(): readonly FileQuestion[] {
    return this.#questions;
  }

  /** The call that started last and still runs. */
  public get live(): LiveCall | undefined {
    const call = [...this.#running.values()].at(-1);
    const item = this.#items[call?.index ?? -1];
    return call !== undefined && item?.kind === 'action'
      ? { target: call.target, tool: item.tool }
      : undefined;
  }

  /** The step of the recipe that runs now. */
  public get step(): string | undefined {
    const item = this.#items[findRunningStep(this.#items)];
    return item?.kind === 'note' ? item.step?.title : undefined;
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
    const item = { isAside: isWaiting, isWaiting, kind: 'message', text: clean(text) } as const;
    if (isWaiting) {
      this.#items.push(item);
    } else {
      this.#add(item);
    }
  }

  /** The session closed, so nobody says any more how its steps end. */
  public stopSteps(): void {
    stopSteps(this.#items);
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
      case 'environment':
      case 'files_waiting':
      case 'leftover_command':
      case 'retrying':
      case 'session_opened':
      case 'sync_failed': {
        this.#tell(event);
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
      case 'side_note':
      case 'side_note_closed': {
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

  #noteStep({ reason, seconds, state, title }: EventOf<'environment'>): void {
    const step = { seconds, state, title: clean(title) };
    const note = {
      isProblem: state === 'failed',
      kind: 'note',
      step,
      text: clean(reason),
    } as const;
    const index = findRunningStep(this.#items, step.title);
    if (index === -1) {
      this.#add(note);
    } else {
      this.#items[index] = note;
    }
  }

  #tell(event: News): void {
    if (event.type === 'environment') {
      this.#noteStep(event);
      return;
    }
    if (event.type === 'files_waiting') {
      this.#questions = event.questions;
    }
    if (event.type === 'session_opened') {
      this.stopSteps();
      this.#facts = { ...this.#facts, ...readFacts(event) };
      if (event.folder === this.#folder) {
        // Another model opens the same session again, and that is no news.
        return;
      }
      this.#folder = event.folder;
    }
    const text = describeNews(event);
    if (text !== '') {
      this.note(text, isBad(event));
    }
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

function isBad(event: News): boolean {
  return event.type === 'files_waiting' || event.type === 'sync_failed';
}

function waits(item: Item): boolean {
  return item.kind === 'message' && item.isWaiting;
}

/** The command tool ends its output with this when the turn was stopped. */
function readFailure(output: string): Action['state'] {
  return output.trimEnd().endsWith('[aborted]') ? 'stopped' : 'failed';
}
