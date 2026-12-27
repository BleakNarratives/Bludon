import type { Outcome } from '@udon/events';
import type { FlowOrder, UdonSession } from '@udon/session';

import type { Asking } from './asking.ts';
import type { Audience } from './audience.ts';
import { describeLimit, noteEnd } from './background.ts';
import type { Background } from './background.ts';
import { moveToCopy, noteNoCopy } from './go-on-in-copy.ts';
import { askWhenThere } from './hosted-session.ts';
import type { Hooks, OpenHosted } from './open-hosted.ts';
import type { WantedSession } from './protocol.ts';
import type { Story } from './story.ts';

export interface WorkParts {
  readonly asking: Asking;
  readonly audience: Audience;
  readonly background: Background;
  readonly close: () => Promise<void>;
  readonly createHooks: () => Hooks;
  readonly isClosing: () => boolean;
  readonly open: OpenHosted;
  readonly story: Story;
}

/** The engine of a live session, and what it does now, with or without a screen. */
export class LiveWork {
  readonly #parts: WorkParts;
  #opening: Promise<UdonSession> | undefined;
  #turn: Promise<Outcome> | undefined;
  /** The session leaves the folder of the developer. */
  #moving: Promise<void> | undefined;
  #model: string | undefined;

  public constructor(parts: WorkParts) {
    this.#parts = parts;
  }

  public get turn(): Promise<Outcome> | undefined {
    return this.#turn;
  }

  /** Missing until the first screen comes. */
  public get opening(): Promise<UdonSession> | undefined {
    return this.#opening;
  }

  public get moving(): Promise<void> | undefined {
    return this.#moving;
  }

  public get isWorking(): boolean {
    return this.#turn !== undefined || this.#moving !== undefined;
  }

  public async open(wanted: WantedSession): Promise<UdonSession> {
    this.#model = wanted.model;
    return this.#open(wanted);
  }

  /** The session, for all that needs no more than the engine. */
  public async use(): Promise<UdonSession> {
    await this.#moving;
    if (this.#opening === undefined) {
      throw new Error('This session is not open yet.');
    }
    return this.#opening;
  }

  /** `from` is the seat of who wrote it. */
  public async send(message: string, from?: string): Promise<Outcome> {
    const session = await this.use();
    const running = this.#turn;
    if (running !== undefined) {
      // Somebody else was faster.
      if (await this.steer(message)) {
        return running;
      }
      await Promise.allSettled([running]);
    }
    return this.#start(session, message, from);
  }

  /** The same, without a wait for the end of the turn. */
  public async start(message: string, from?: string): Promise<void> {
    const session = await this.use();
    void askWhenThere(this.#start(session, message, from));
  }

  public async runFlow(order: FlowOrder): Promise<Outcome> {
    const session = await this.use();
    return this.#run(session, async () => session.runFlow(order));
  }

  public async steer(message: string): Promise<boolean> {
    const session = await this.use();
    const isTaken = session.steer(message);
    if (isTaken) {
      this.#parts.story.wait(message);
    }
    return isTaken;
  }

  public async takeUnread(): Promise<readonly string[]> {
    const session = await this.use();
    this.#parts.story.forgetWaiting();
    return session.takeUnread();
  }

  /** The agent asks before each step. */
  public async mayGoOn(): Promise<boolean> {
    if (!(await this.#parts.background.mayGoOn())) {
      return false;
    }
    const session = await this.#opening;
    if (session?.leaveProject !== undefined && this.#parts.audience.screen === undefined) {
      this.#moving ??= this.#leaveProject(session, session.leaveProject);
    }
    return this.#moving === undefined;
  }

  /** The last screen has gone. Gives true when the work goes on. */
  public async goOnAlone(): Promise<boolean> {
    if (!this.isWorking || this.#parts.isClosing()) {
      return this.#goOn('done');
    }
    this.#workAway(await this.use());
    return true;
  }

  public async stopAtLimit(minutes: number): Promise<void> {
    const session = await this.use();
    session.noteStop(describeLimit(minutes));
    await this.#parts.close();
  }

  async #open(wanted: WantedSession): Promise<UdonSession> {
    this.#opening = this.#parts.open(wanted, this.#parts.createHooks());
    return this.#opening;
  }

  async #start(session: UdonSession, message: string, from?: string): Promise<Outcome> {
    const { audience, story } = this.#parts;
    story.say(message);
    audience.tell({ text: message, type: 'user_message' }, from);
    return this.#run(session, async () => session.send(message));
  }

  async #run(session: UdonSession, work: () => Promise<Outcome>): Promise<Outcome> {
    const { audience, isClosing, story } = this.#parts;
    const turn = work();
    this.#turn = turn;
    audience.tellPresent();
    let outcome: Outcome = 'failed';
    try {
      outcome = await turn;
      return outcome;
    } finally {
      this.#turn = undefined;
      audience.tellPresent();
      // A screen gets the end of the turn first, and it can have the next message.
      if (audience.screen === undefined && this.#moving === undefined) {
        if (!isClosing()) {
          noteEnd(session, outcome, story.events);
        }
        void this.#goOn(outcome, true);
      }
    }
  }

  #workAway(session: UdonSession): void {
    session.noteAway('works');
    this.#parts.background.start(session);
  }

  /** Nobody looks at the work, so it must not happen in the folder of the developer. */
  async #leaveProject(session: UdonSession, copy: () => Promise<string>): Promise<void> {
    const { asking, close, story } = this.#parts;
    let problem = '';
    try {
      const { next, work } = await moveToCopy(session, copy, {
        open: async (resume) => this.#open({ mode: asking.mode, model: this.#model, resume }),
        story,
        waitForTurn: async () => this.#turn,
      });
      void this.#run(next, work);
    } catch (error) {
      problem = error instanceof Error ? error.message : String(error);
    }
    this.#moving = undefined;
    if (problem !== '') {
      await noteNoCopy(this.#opening, problem);
      // Somebody can close it already, and that waits for the end of this move.
      void close();
    }
  }

  /** Without a screen, nobody else gives the agent the messages that it has not read. */
  async #goOn(outcome: Outcome, isAway = false): Promise<boolean> {
    const { audience, background, close, isClosing, story } = this.#parts;
    // It has no messages when it never opened.
    const next = outcome === 'done' ? await this.takeUnread().catch(() => []) : [];
    if (next.length > 0 && !isClosing()) {
      this.#workAway(await this.use());
      void this.send(next.join('\n\n'));
      return true;
    }
    if (isAway && !isClosing()) {
      background.end(outcome, story.events);
      // The developer sees the result when they come back.
      const session = await this.#opening;
      await session?.waitForCheck();
    }
    // Somebody can come back in the meantime, and the agent can work for them again.
    if (audience.screen === undefined && this.#turn === undefined) {
      await close();
    }
    return !isClosing();
  }
}
