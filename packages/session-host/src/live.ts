import type { Outcome, UdonEvent } from '@udon/events';
import type { OpenSessionOptions, UdonSession } from '@udon/session';

import type { OpenedSession, ScreenLink, SessionStatus, WantedSession } from './protocol.ts';
import { Story } from './story.ts';

type Hooks = Required<Pick<OpenSessionOptions, 'onEvent' | 'onRecipe' | 'onRemote' | 'onStep'>>;

/** Opens the engine. Only the command knows the providers. */
export type OpenHosted = (wanted: WantedSession, hooks: Hooks) => Promise<UdonSession>;

/**
 * One session that lives without a screen. It ends when no screen is there and nothing is left to
 * do, so no process stays without a reason.
 */
export class LiveSession {
  readonly #open: OpenHosted;
  readonly #story = new Story();
  readonly #end = Promise.withResolvers<boolean>();
  #opening: Promise<UdonSession> | undefined;
  #screen: ScreenLink | undefined;
  #turn: Promise<Outcome> | undefined;
  #closing: Promise<void> | undefined;
  #questions = 0;

  public constructor(open: OpenHosted) {
    this.#open = open;
  }

  /** Settles when the session has closed. */
  public get ended(): Promise<boolean> {
    return this.#end.promise;
  }

  public get status(): SessionStatus {
    return { hasScreen: this.#screen !== undefined, isWorking: this.#turn !== undefined };
  }

  public get turn(): Promise<Outcome> | undefined {
    return this.#turn;
  }

  /** A screen came at least once. */
  public get isUsed(): boolean {
    return this.#opening !== undefined;
  }

  public async open(wanted: WantedSession, screen: ScreenLink): Promise<OpenedSession> {
    if (this.#screen !== undefined) {
      throw new Error('Another Udon has this session open.');
    }
    if (this.#closing !== undefined) {
      throw new Error('This session closes now. Open it again in a moment.');
    }
    this.#screen = screen;
    if (this.#opening !== undefined) {
      const { id } = await this.#opening;
      // The same way as the news, so nothing can come before what was earlier.
      screen.onEvents(this.#story.events);
      return { ...this.#describe(id), history: [] };
    }
    this.#opening = this.#open(wanted, this.#createHooks());
    try {
      const { history, id } = await this.#opening;
      this.#story.add(...history);
      return { ...this.#describe(id), history };
    } catch (error) {
      this.#end.resolve(true);
      throw error;
    }
  }

  /** The session, for all that needs no more than the engine. */
  public async use(): Promise<UdonSession> {
    if (this.#opening === undefined) {
      throw new Error('This session is not open yet.');
    }
    return this.#opening;
  }

  public async send(message: string): Promise<Outcome> {
    const session = await this.use();
    this.#story.say(message);
    this.#turn = session.send(message);
    let outcome: Outcome = 'failed';
    try {
      outcome = await this.#turn;
      return outcome;
    } finally {
      this.#turn = undefined;
      // A screen gets the end of the turn first, and it can have the next message.
      if (this.#screen === undefined) {
        void this.#goOn(outcome);
      }
    }
  }

  public async steer(message: string): Promise<boolean> {
    const session = await this.use();
    const isTaken = session.steer(message);
    if (isTaken) {
      this.#story.wait(message);
    }
    return isTaken;
  }

  public async takeUnread(): Promise<readonly string[]> {
    const session = await this.use();
    this.#story.forgetWaiting();
    return session.takeUnread();
  }

  /** The screen went, or its terminal was closed. Gives true when the work goes on. */
  public async leave(screen: ScreenLink): Promise<boolean> {
    if (this.#screen !== screen) {
      return true;
    }
    this.#screen = undefined;
    if (this.#turn !== undefined) {
      return true;
    }
    return this.#goOn('done');
  }

  public async close(): Promise<void> {
    this.#closing ??= this.#closeAll();
    await this.#closing;
  }

  async #closeAll(): Promise<void> {
    try {
      const session = await this.#opening;
      if (this.#turn !== undefined) {
        await session?.abort();
      }
      await session?.[Symbol.asyncDispose]();
    } catch {
      // It never opened.
    }
    this.#end.resolve(true);
  }

  #describe(id: string): Omit<OpenedSession, 'history'> {
    return { id, isWorking: this.#turn !== undefined, waiting: this.#story.waiting };
  }

  /** Without a screen, nobody else gives the agent the messages that it has not read. */
  async #goOn(outcome: Outcome): Promise<boolean> {
    const next = outcome === 'done' ? await this.#takeLast() : [];
    if (next.length > 0) {
      void this.send(next.join('\n\n'));
      return true;
    }
    await this.close();
    return false;
  }

  async #takeLast(): Promise<readonly string[]> {
    try {
      return await this.takeUnread();
    } catch {
      // It never opened, so it has no messages.
      return [];
    }
  }

  #createHooks(): Hooks {
    return {
      onEvent: (event: UdonEvent) => {
        this.#story.add(event);
        this.#screen?.onEvents([event]);
      },
      onRecipe: {
        allow: async (question, signal) =>
          this.#ask(signal, false, async (screen, key) => screen.allowRecipe(question, key)),
        askValue: async (name, signal) =>
          this.#ask(signal, '', async (screen, key) => screen.askValue(name, key)),
      },
      onRemote: async (place) =>
        this.#ask(undefined, false, async (screen) => screen.allowRemote(place)),
      onStep: (step) => {
        this.#screen?.onStep(step);
      },
    };
  }

  /** Without a screen, or when it goes, the answer is no. */
  async #ask<Answer>(
    signal: AbortSignal | undefined,
    no: Answer,
    question: (screen: ScreenLink, key: number) => Promise<Answer>,
  ): Promise<Answer> {
    const screen = this.#screen;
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
