import type { CallQuestion } from '@udon/events';

import type { AwayQuestion } from './backend.ts';
import { askCall } from './call-question.ts';
import type { PanelHost } from './panel.ts';
import { RecipeQuestion } from './recipe-question.ts';
import { askRemote } from './remote-question.ts';
import { WaitingQuestion } from './waiting-question.ts';

/** All that the engine asks. One question waits at a time. */
export class Questions {
  public readonly recipe: RecipeQuestion;
  readonly #waiting: WaitingQuestion;

  public constructor(host: PanelHost) {
    this.#waiting = new WaitingQuestion(host);
    this.recipe = new RecipeQuestion(host, this.#waiting);
  }

  /** The session of this screen waits for an answer. */
  public get isOpen(): boolean {
    return this.#waiting.isOpen;
  }

  /** Asks what an agent without a screen wants to know. */
  public async askAway(question: AwayQuestion): Promise<boolean> {
    // Nothing takes it back. The answer comes too late when the agent has stopped.
    const { signal } = new AbortController();
    return question.kind === 'call'
      ? this.askCall(question.call, signal)
      : this.recipe.allow(question.spending, signal);
  }

  /** Asks before a step of an agent. */
  public async askCall(question: CallQuestion, signal: AbortSignal): Promise<boolean> {
    return askCall(this.#waiting, question, signal);
  }

  /** Asks before the files of the project go to another computer. */
  public async askRemote(place: string, signal: AbortSignal): Promise<boolean> {
    return askRemote(this.#waiting, place, signal);
  }

  /** Shows the question that still waits. */
  public show(): void {
    this.#waiting.show();
  }
}
