import type { PanelHost } from './panel.ts';
import { TextPanel } from './text-panel.ts';
import type { Content } from './text-panel.ts';

export interface Question {
  readonly title: string;
  readonly content: Content;
  /** What ctrl+r does. */
  readonly yes: string;
  /** What esc does. */
  readonly no: string;
}

interface Waiting {
  readonly question: Question;
  readonly answer: PromiseWithResolvers<boolean>;
}

/** A question that the engine asks while the developer does something else. */
export class WaitingQuestion {
  readonly #host: PanelHost;
  #waiting: Waiting | undefined;

  public constructor(host: PanelHost) {
    this.#host = host;
  }

  public get isOpen(): boolean {
    return this.#waiting !== undefined;
  }

  /** `signal` takes the question back, and the answer is no then. */
  public async ask(question: Question, signal: AbortSignal): Promise<boolean> {
    // Another question can still be open, and each one needs its own answer.
    while (this.#waiting !== undefined) {
      await this.#waiting.answer.promise;
    }
    if (signal.aborted) {
      return false;
    }
    const waiting = { answer: Promise.withResolvers<boolean>(), question };
    signal.addEventListener('abort', () => {
      this.#answer(waiting, false);
    });
    this.#waiting = waiting;
    this.show();
    return waiting.answer.promise;
  }

  /** Shows the question that still waits, for example after another panel took its place. */
  public show(): void {
    const waiting = this.#waiting;
    if (waiting === undefined) {
      return;
    }
    const { content, no, title, yes } = waiting.question;
    this.#host.open(
      new TextPanel(this.#host.context, this.#host.theme, {
        content,
        // This opens while the developer writes, and an enter for the message must not count.
        isYes: ({ ctrl, name }) => ctrl && name === 'r',
        keys: `ctrl+r ${yes}   ↑ ↓ scroll   esc ${no}`,
        onEnter: () => {
          this.#answer(waiting, true);
        },
        onEsc: () => {
          this.#answer(waiting, false);
        },
        title,
      }),
    );
  }

  #answer(waiting: Waiting, isYes: boolean): void {
    if (this.#waiting === waiting) {
      this.#waiting = undefined;
      this.#host.close();
    }
    waiting.answer.resolve(isYes);
  }
}
