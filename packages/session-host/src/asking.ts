import type { OpenSessionOptions } from '@udon/session';

import type { ScreenLink } from './protocol.ts';

/** Asks the developer on the screen that is there now. Without one, or when it goes, the answer is no. */
export class Asking {
  readonly #findScreen: () => ScreenLink | undefined;
  #questions = 0;

  public constructor(findScreen: () => ScreenLink | undefined) {
    this.#findScreen = findScreen;
  }

  public createHooks(): Required<Pick<OpenSessionOptions, 'onRecipe' | 'onRemote'>> {
    return {
      onRecipe: {
        allow: async (question, signal) =>
          this.#ask(signal, false, async (screen, key) => screen.allowRecipe(question, key)),
        askValue: async (name, signal) =>
          this.#ask(signal, '', async (screen, key) => screen.askValue(name, key)),
      },
      onRemote: async (place) =>
        this.#ask(undefined, false, async (screen) => screen.allowRemote(place)),
    };
  }

  async #ask<Answer>(
    signal: AbortSignal | undefined,
    no: Answer,
    question: (screen: ScreenLink, key: number) => Promise<Answer>,
  ): Promise<Answer> {
    const screen = this.#findScreen();
    if (screen === undefined || signal?.aborted === true) {
      return no;
    }
    this.#questions += 1;
    const key = this.#questions;
    const takeBack = (): void => {
      screen.takeBack(key);
    };
    signal?.addEventListener('abort', takeBack);
    try {
      return await question(screen, key);
    } catch {
      return no;
    } finally {
      signal?.removeEventListener('abort', takeBack);
    }
  }
}
