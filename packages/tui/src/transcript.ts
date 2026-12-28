import { clean } from '@udon/events';
import type { FileQuestion, Mode, Outcome, UdonEvent } from '@udon/events';

import { ActionItems, isCall } from './action-items.ts';
import type { CallEvent } from './action-items.ts';
import { endAsides, endText, updateAside } from './aside-items.ts';
import { showCards } from './cards.ts';
import { readFacts } from './facts.ts';
import type { Facts } from './facts.ts';
import { FleetWatch } from './fleet-watch.ts';
import { FlowItems } from './flow-items.ts';
import { waits } from './items.ts';
import type { Item, LiveCall } from './items.ts';
import { describeNews, isBad, isNews } from './news.ts';
import type { News } from './news.ts';
import { findRunningStep, stopSteps } from './steps.ts';

export type { Action, Answer, Call, Item, LiveCall, Message, Note } from './items.ts';

type EventOf<T extends UdonEvent['type']> = Extract<UdonEvent, { type: T }>;

/** The session as a list of things to show. It changes with each event. */
export class Transcript {
  /** What each agent of a fleet does. */
  public readonly fleet = new FleetWatch();
  readonly #items: Item[] = [];
  readonly #flow = new FlowItems(this.#items);
  readonly #actions = new ActionItems(this.#items);
  #facts: Facts = {};
  #folder: string | undefined;
  #lastOutcome: Outcome | undefined;
  #questions: readonly FileQuestion[] = [];
  /** Who wrote the messages without the name of a guest. */
  readonly #owner: string;

  public constructor(owner = 'you') {
    this.#owner = owner;
  }

  public get items(): readonly Item[] {
    return this.#items;
  }

  /** A flow stands still, until the developer says yes. */
  public get isFlowPaused(): boolean {
    return this.#flow.isPaused;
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

  public get live(): LiveCall | undefined {
    return this.#actions.live;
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

  /** How many messages Udon has not read yet. */
  public get waiting(): number {
    return this.#items.filter((item) => waits(item)).length;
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
    // The agent works now, so the yes has to wait for its end.
    this.#flow.dropOffer();
    const item = {
      isAside: isWaiting,
      isWaiting,
      kind: 'message',
      owner: this.#owner,
      text: clean(text),
    } as const;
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

  /** A card in the chat says when a flow needs the developer. Gives true when it does. */
  public showFlow(): boolean {
    this.#flow.show(this.#lastIndex);
    return this.#flow.isPaused;
  }

  public fail(error: unknown): void {
    this.note(error instanceof Error ? error.message : String(error), true);
  }

  /** This screen missed too much, so the whole story comes again. */
  public startOver(): void {
    this.#items.length = 0;
    this.#facts = {};
    this.#folder = undefined;
    this.#questions = [];
    this.#actions.endTurn();
  }

  /** The developer chose this on this screen. */
  public setMode(mode: Mode): void {
    this.#facts = { ...this.#facts, mode };
  }

  /** The developer chose another model. */
  public setModel(model: NonNullable<Facts['model']>): void {
    this.#facts = { ...this.#facts, answers: undefined, model };
  }

  public note(text: string, isProblem = false): void {
    this.#add({ isProblem, kind: 'note', text: clean(text) });
  }

  public apply(event: UdonEvent): void {
    this.fleet.follow(event);
    if (isNews(event)) {
      this.#tell(event);
    } else if (isCall(event)) {
      this.#followCall(event);
    } else {
      this.#read(event);
    }
  }

  #read(event: Exclude<UdonEvent, CallEvent | News>): void {
    switch (event.type) {
      case 'user_message': {
        this.say(event.text, false);
        break;
      }
      case 'message_read':
      case 'quick_answer': {
        this.#readAside(event);
        break;
      }
      case 'text': {
        this.#addText(event.delta);
        break;
      }
      case 'text_ended': {
        endText(this.#items);
        break;
      }
      case 'check':
      case 'context':
      case 'decisions':
      case 'flow':
      case 'job_started':
      case 'limits':
      case 'present':
      case 'fleet':
      case 'side_note':
      case 'side_note_closed':
      case 'watch_note': {
        this.#noteFacts(event);
        break;
      }
      case 'part_news': {
        // Only the view of the fleet shows it.
        break;
      }
      case 'turn_ended': {
        this.#endTurn(event);
        break;
      }
    }
  }

  #readAside(event: EventOf<'message_read' | 'quick_answer'>): void {
    const isKnown = updateAside(this.#items, event);
    if (!isKnown && event.type === 'message_read') {
      // Somebody wrote it on another screen.
      this.say(event.message, false);
    }
  }

  /** Adds what Udon does or says. The messages that wait stay at the end, so they never cut it in two. */
  #add(item: Item): number {
    const index = this.#lastIndex + 1;
    this.#items.splice(index, 0, item);
    return index;
  }

  #noteFacts(event: Parameters<typeof readFacts>[0]): void {
    this.#facts = { ...this.#facts, ...readFacts(event) };
    showCards(this.#items, event, this.#lastIndex);
    this.#flow.follow(event, this.#lastIndex);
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
    if (event.type === 'model_used') {
      this.#noteFacts(event);
    }
    if (event.type === 'files_waiting') {
      this.#questions = event.questions;
    }
    if (event.type === 'session_opened') {
      this.stopSteps();
      this.#noteFacts(event);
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

  #addText(delta: string): void {
    const index = this.#lastIndex;
    const last = this.#items[index];
    if (last?.kind === 'answer' && !last.isComplete) {
      this.#items[index] = { ...last, text: last.text + clean(delta) };
      return;
    }
    this.#add({ isComplete: false, kind: 'answer', text: clean(delta) });
  }

  #followCall(event: CallEvent): void {
    if (event.type === 'tool_started') {
      this.#lastOutcome = undefined;
    }
    this.#actions.follow(event, this.#lastIndex);
  }

  #endTurn({ outcome, reason }: EventOf<'turn_ended'>): void {
    // A message that waits is the next thing that Udon does, also after a stop.
    const goesOn = this.hasWaiting;
    endAsides(this.#items);
    endText(this.#items);
    this.#actions.endTurn();
    this.#lastOutcome = outcome;
    if (outcome === 'failed') {
      this.note(reason ?? 'Udon stopped, and nobody said why.', true);
    }
    if (outcome === 'aborted' && !goesOn && !this.#flow.isPaused) {
      this.note('Stopped. Write to go on.');
    }
    this.showFlow();
  }
}
