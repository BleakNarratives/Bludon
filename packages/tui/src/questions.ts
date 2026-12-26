import type { CallQuestion } from '@udon/events';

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
