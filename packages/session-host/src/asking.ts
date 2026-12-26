import type { CallQuestion, Mode } from '@udon/events';
import type { OpenSessionOptions } from '@udon/session';

import type { ScreenLink } from './protocol.ts';

/** Asks the developer on the screen that is there now. Without one, or when it goes, the answer is no. */
export class Asking {
  readonly #findScreen: () => ScreenLink | undefined;
  /** The developer said yes to exactly these commands, and is not asked again. */
  readonly #allowed = new Set<string>();
  #mode: Mode = 'free';
  #questions = 0;

  public constructor(findScreen: () => ScreenLink | undefined) {
    this.#findScreen = findScreen;
  }

  public get mode(): Mode {
    return this.#mode;
  }

  /** What the agents may do without the developer from now on. */
  public setMode(mode: Mode): void {
    this.#mode = mode;
  }

  public createHooks(): Required<Pick<OpenSessionOptions, 'onRecipe' | 'onRemote' | 'permission'>> {
    return {
      onRecipe: {
        allow: async (question, signal) =>
          this.#ask(signal, false, async (screen, key) => screen.allowRecipe(question, key)),
        askValue: async (name, signal) =>
          this.#ask(signal, '', async (screen, key) => screen.askValue(name, key)),
        isThere: () => this.#findScreen() !== undefined,
      },
      onRemote: async (place) =>
        this.#ask(undefined, false, async (screen) => screen.allowRemote(place)),
      permission: {
        ask: async (question, signal) => this.#askCall(question, signal),
        readMode: () => this.#mode,
      },
    };
  }

  async #askCall(question: CallQuestion, signal: AbortSignal | undefined): Promise<boolean> {
    const { target, tool } = question;
    if (tool === 'bash' && this.#allowed.has(target)) {
      return true;
    }
    const isAllowed = await this.#ask(signal, false, async (screen, key) =>
      screen.allowCall(question, key),
    );
    if (isAllowed && tool === 'bash') {
      this.#allowed.add(target);
    }
    return isAllowed;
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
