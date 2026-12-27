import type { CallQuestion, Mode } from '@udon/events';
import type { OpenSessionOptions } from '@udon/session';

import type { Background } from './background.ts';
import type { AwayQuestion, ScreenLink } from './protocol.ts';

export interface AskingEvents {
  readonly findScreen: () => ScreenLink | undefined;
  /** The session leaves the folder of the developer before it asks without a screen. */
  readonly mayGoOn: () => Promise<boolean>;
  /** Nobody knows how long the developer needs, so the limits do not count then. */
  readonly background: Pick<Background, 'rest' | 'wake'>;
}

/** `moved` means that a screen came, and it asks from now on. */
type Answer = boolean | 'moved';

interface Waiting {
  readonly question: AwayQuestion;
  readonly answer: PromiseWithResolvers<Answer>;
}

interface Asked {
  readonly describe: (id: string) => AwayQuestion;
  readonly onScreen: (screen: ScreenLink, key: number) => Promise<boolean>;
  readonly signal: AbortSignal | undefined;
}

/**
 * Asks the developer on the screen that is there now. Without one, a step of the agent and the
 * spending limit wait for an answer from the list of the agents. All else gets a no.
 */
export class Asking {
  readonly #events: AskingEvents;
  /** The developer said yes to exactly these commands, and is not asked again. */
  readonly #allowed = new Set<string>();
  readonly #waiting = new Map<string, Waiting>();
  #mode: Mode = 'free';
  /** A guest wrote since the developer chose the mode. */
  #hasGuestWords = false;
  #questions = 0;
  #isClosed = false;

  public constructor(events: AskingEvents) {
    this.#events = events;
  }

  /** The words of a guest are never a yes, so the developer says it to each step from then on. */
  public get mode(): Mode {
    return this.#hasGuestWords ? 'manual' : this.#mode;
  }

  /** The mode is stricter than the developer chose it. */
  public get hasGuestWords(): boolean {
    return this.#hasGuestWords;
  }

  /** The first question that waits without a screen. */
  public get waiting(): AwayQuestion | undefined {
    return this.#waiting.values().next().value?.question;
  }

  /** What the agents may do without the developer from now on. */
  public setMode(mode: Mode): void {
    this.#mode = mode;
    this.#hasGuestWords = false;
  }

  /** An invited person writes to the agent. */
  public hearGuest(): void {
    this.#hasGuestWords = true;
  }

  /** The answer from the list. Gives false when this question does not wait any more. */
  public answer(questionId: string, isYes: boolean): boolean {
    const waiting = this.#waiting.get(questionId);
    waiting?.answer.resolve(isYes);
    return waiting !== undefined;
  }

  /** A screen came, so it asks what waits. */
  public moveToScreen(): void {
    for (const { answer } of this.#waiting.values()) {
      answer.resolve('moved');
    }
  }

  /** The session closes, so the answer to each question is no. */
  public close(): void {
    this.#isClosed = true;
    for (const { answer } of this.#waiting.values()) {
      answer.resolve(false);
    }
  }

  public createHooks(): Required<Pick<OpenSessionOptions, 'onRecipe' | 'onRemote' | 'permission'>> {
    return {
      onRecipe: {
        allow: async (question, signal) => {
          const onScreen: Asked['onScreen'] = async (screen, key) =>
            screen.allowRecipe(question, key);
          return question.kind === 'spending'
            ? this.#askOrWait({
                describe: (id) => ({ id, kind: 'spending', spending: question }),
                onScreen,
                signal,
              })
            : this.#ask(signal, false, onScreen);
        },
        askValue: async (name, signal) =>
          this.#ask(signal, '', async (screen, key) => screen.askValue(name, key)),
        isThere: () => this.#events.findScreen() !== undefined,
      },
      onRemote: async (place) =>
        this.#ask(undefined, false, async (screen, key) => screen.allowRemote(place, key)),
      permission: {
        ask: async (question, signal) => this.#askCall(question, signal),
        readMode: () => this.mode,
      },
    };
  }

  async #askCall(call: CallQuestion, signal: AbortSignal | undefined): Promise<boolean> {
    const { target, tool } = call;
    if (tool === 'bash' && this.#allowed.has(target)) {
      return true;
    }
    const isAllowed = await this.#askOrWait({
      describe: (id) => ({ call, id, kind: 'call' }),
      onScreen: async (screen, key) => screen.allowCall(call, key),
      signal,
    });
    if (isAllowed && tool === 'bash') {
      this.#allowed.add(target);
    }
    return isAllowed;
  }

  /** The developer can leave and come back while the question is open. */
  async #askOrWait(asked: Asked): Promise<boolean> {
    const { onScreen, signal } = asked;
    const { findScreen, mayGoOn } = this.#events;
    while (!this.#isClosed && signal?.aborted !== true) {
      const screen = findScreen();
      if (screen !== undefined) {
        const answer = await this.#ask(signal, undefined, onScreen);
        // Without an answer, the screen went. A screen that is still there could not ask.
        if (answer !== undefined || findScreen() === screen) {
          return answer ?? false;
        }
      } else if (!(await mayGoOn())) {
        return false;
      } else if (findScreen() === undefined) {
        const answer = await this.#wait(asked);
        if (answer !== 'moved') {
          return answer && (await mayGoOn());
        }
      }
    }
    return false;
  }

  async #wait({ describe, signal }: Asked): Promise<Answer> {
    // A counter starts again with each process, and the yes for an old question would count here.
    const id = crypto.randomUUID();
    const answer = Promise.withResolvers<Answer>();
    const takeBack = (): void => {
      answer.resolve(false);
    };
    signal?.addEventListener('abort', takeBack);
    this.#waiting.set(id, { answer, question: describe(id) });
    this.#events.background.rest();
    try {
      return await answer.promise;
    } finally {
      signal?.removeEventListener('abort', takeBack);
      this.#waiting.delete(id);
      if (this.#waiting.size === 0 && !this.#isClosed) {
        this.#events.background.wake();
      }
    }
  }

  async #ask<Said>(
    signal: AbortSignal | undefined,
    no: Said,
    question: (screen: ScreenLink, key: number) => Promise<Said>,
  ): Promise<Said> {
    const screen = this.#events.findScreen();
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
