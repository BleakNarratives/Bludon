import type { CallQuestion, UdonEvent } from '@udon/events';
import type { RecipeDialog } from '@udon/session';
import { RpcTarget } from 'capnweb';

import type { OpenStep, RecipeQuestion } from './protocol.ts';

/** How the screen answers the questions of the session. */
export interface ScreenDialogs {
  /** Asks before a step of an agent. */
  readonly onCall: (question: CallQuestion, signal: AbortSignal) => Promise<boolean>;
  readonly onEvent: (event: UdonEvent) => void;
  readonly onRecipe: RecipeDialog;
  readonly onRemote: (place: string, signal: AbortSignal) => Promise<boolean>;
  readonly onStep: (step: OpenStep) => void;
}

/** The process of the session asks through this. */
export class Screen extends RpcTarget {
  readonly #dialogs: ScreenDialogs;
  readonly #questions = new Map<number, AbortController>();

  public constructor(dialogs: ScreenDialogs) {
    super();
    this.#dialogs = dialogs;
  }

  public async allowCall(question: CallQuestion, key: number): Promise<boolean> {
    return this.#dialogs.onCall(question, this.#follow(key));
  }

  public async allowRecipe(question: RecipeQuestion, key: number): Promise<boolean> {
    return this.#dialogs.onRecipe.allow(question, this.#follow(key));
  }

  public async allowRemote(place: string, key: number): Promise<boolean> {
    return this.#dialogs.onRemote(place, this.#follow(key));
  }

  public async askValue(name: string, key: number): Promise<string> {
    return this.#dialogs.onRecipe.askValue(name, this.#follow(key));
  }

  public onEvents(events: readonly UdonEvent[]): void {
    for (const event of events) {
      this.#dialogs.onEvent(event);
    }
  }

  public onStep(step: OpenStep): void {
    this.#dialogs.onStep(step);
  }

  public takeBack(key: number): void {
    this.#questions.get(key)?.abort();
    this.#questions.delete(key);
  }

  /** The connection broke. The session asks again when it is back. */
  public takeBackAll(): void {
    for (const key of this.#questions.keys()) {
      this.takeBack(key);
    }
  }

  #follow(key: number): AbortSignal {
    const controller = new AbortController();
    this.#questions.set(key, controller);
    return controller.signal;
  }
}
