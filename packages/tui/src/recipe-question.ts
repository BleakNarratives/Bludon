import { clean } from '@udon/events';

import type { AskRecipe } from './backend.ts';
import type { PanelHost } from './panel.ts';
import { createLine, TextPanel } from './text-panel.ts';

const WHY = [
  'This project says what a sandbox needs. Udon runs these commands in the container, not on',
  'your computer. They can use the internet. Udon asks this once for each project.',
] as const;

interface Waiting {
  readonly recipe: string;
  readonly answer: PromiseWithResolvers<boolean>;
}

/** Asks before the recipe of a project runs for the first time. */
export class RecipeQuestion {
  readonly #host: PanelHost;
  #waiting: Waiting | undefined;

  public constructor(host: PanelHost) {
    this.#host = host;
  }

  public readonly ask: AskRecipe = async (recipe, signal) => {
    const waiting = { answer: Promise.withResolvers<boolean>(), recipe };
    signal.addEventListener('abort', () => {
      this.#answer(waiting, false);
    });
    this.#waiting = waiting;
    this.show();
    return waiting.answer.promise;
  };

  /** Shows the question that still waits, for example after another panel took its place. */
  public show(): void {
    const waiting = this.#waiting;
    if (waiting === undefined) {
      return;
    }
    const lines = [...WHY, '', ...clean(waiting.recipe).trimEnd().split('\n')];
    this.#host.open(
      new TextPanel(this.#host.context, this.#host.theme, {
        content: (context, theme) => lines.map((line) => createLine(context, theme, [line, ''])),
        // This opens while the developer writes, and an enter for the message must not count.
        isYes: ({ ctrl, name }) => ctrl && name === 'r',
        keys: 'ctrl+r runs it   ↑ ↓ scroll   esc goes on without it',
        onEnter: () => {
          this.#answer(waiting, true);
        },
        onEsc: () => {
          this.#answer(waiting, false);
        },
        title: 'Run the recipe of this project?',
      }),
    );
  }

  #answer(waiting: Waiting, isAllowed: boolean): void {
    if (this.#waiting === waiting) {
      this.#waiting = undefined;
      this.#host.close();
    }
    waiting.answer.resolve(isAllowed);
  }
}
