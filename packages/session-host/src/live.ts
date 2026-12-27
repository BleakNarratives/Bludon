import type { Outcome } from '@udon/events';
import type { FlowOrder, UdonSession } from '@udon/session';

import { Asking } from './asking.ts';
import { Background, describeLimit, noteEnd } from './background.ts';
import type { BackgroundLimits } from './background.ts';
import { closeSession, openAgain } from './close-session.ts';
import { moveToCopy, noteNoCopy } from './go-on-in-copy.ts';
import { createHooks } from './open-hosted.ts';
import type { OnNotice, OpenHosted } from './open-hosted.ts';
import type {
  Closing,
  OpenedSession,
  ScreenLink,
  SessionStatus,
  WantedSession,
} from './protocol.ts';
import { Story } from './story.ts';

/**
 * One session that lives without a screen. It ends when no screen is there and nothing is left to
 * do, so no process stays without a reason.
 */
export class LiveSession {
  public readonly asking: Asking;
  readonly #open: (wanted: WantedSession) => Promise<UdonSession>;
  readonly #background: Background;
  readonly #story = new Story();
  readonly #end = Promise.withResolvers<boolean>();
  #opening: Promise<UdonSession> | undefined;
  #screen: ScreenLink | undefined;
  #turn: Promise<Outcome> | undefined;
  #closing: Promise<void> | undefined;
  /** The session leaves the folder of the developer. */
  #moving: Promise<void> | undefined;
  #model: string | undefined;

  public constructor(open: OpenHosted, limits: BackgroundLimits, onNotice: OnNotice) {
    this.#background = new Background(limits, {
      onLimit: () => {
        void this.#stopAtLimit(limits.minutes);
      },
      onNotice: (state) => {
        onNotice(state, this.#story.title);
      },
    });
    const state = {
      findScreen: () => this.#screen,
      isMoving: () => this.#moving !== undefined,
      mayGoOn: async () => this.#mayGoOn(),
    };
    this.asking = new Asking({ ...state, background: this.#background });
    const hooks = createHooks({ ...state, asking: this.asking, story: this.#story });
    this.#open = async (wanted) => open(wanted, hooks);
  }

  /** Settles when the session has closed. */
  public get ended(): Promise<boolean> {
    return this.#end.promise;
  }

  public get status(): SessionStatus {
    return {
      hasScreen: this.#screen !== undefined,
      isClosing: this.#closing !== undefined,
      isWaiting: this.#background.isWaiting,
      isWorking: this.#turn !== undefined,
      question: this.#screen === undefined ? this.asking.waiting : undefined,
      title: this.#story.title,
    };
  }

  public get turn(): Promise<Outcome> | undefined {
    return this.#turn;
  }

  /** A screen came at least once. */
  public get isUsed(): boolean {
    return this.#opening !== undefined;
  }

  get #isWorking(): boolean {
    return this.#turn !== undefined || this.#moving !== undefined;
  }

  public async open(wanted: WantedSession, screen: ScreenLink): Promise<Closing | OpenedSession> {
    if (this.#screen !== undefined) {
      throw new Error('Another Udon has this session open.');
    }
    if (this.#closing !== undefined) {
      return { isClosing: true };
    }
    this.#screen = screen;
    if (this.#opening !== undefined) {
      return this.#join(screen);
    }
    this.#model = wanted.model;
    this.#opening = this.#open(wanted);
    try {
      const { history, id, stopReason } = await this.#opening;
      this.#story.add(...history);
      return { ...this.#describe(id), history, stopReason };
    } catch (error) {
      this.#end.resolve(true);
      throw error;
    }
  }

  /** The session, for all that needs no more than the engine. */
  public async use(): Promise<UdonSession> {
    await this.#moving;
    if (this.#opening === undefined) {
      throw new Error('This session is not open yet.');
    }
    return this.#opening;
  }

  public async send(message: string): Promise<Outcome> {
    const session = await this.use();
    this.#story.say(message);
    return this.#run(session, async () => session.send(message));
  }

  public async runFlow(order: FlowOrder): Promise<Outcome> {
    const session = await this.use();
    return this.#run(session, async () => session.runFlow(order));
  }

  /** Sends a message and leaves, so the agent works without a screen from the start. */
  public async sendAway(message: string, screen: ScreenLink): Promise<void> {
    const session = await this.use();
    this.#story.say(message);
    void this.#run(session, async () => session.send(message));
    await this.leave(screen);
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

  // Another process could open it too, but when the screen goes before that, no servers stop.
  /** Opens the session again with another model. Waits only until the old one has closed. */
  public async changeModel(model: string): Promise<void> {
    if (this.#opening === undefined || this.#closing !== undefined) {
      return;
    }
    this.#model = model;
    const { closed, opening } = openAgain({
      before: this.#opening,
      end: this.#end,
      open: async (resume) => this.#openEarlier(resume),
      turn: this.#turn,
    });
    this.#opening = opening;
    await closed;
  }

  /** The screen went, or its terminal was closed. Gives true when the work goes on. */
  public async leave(screen: ScreenLink): Promise<boolean> {
    if (this.#screen !== screen) {
      return true;
    }
    this.#screen = undefined;
    if (this.#isWorking && this.#closing === undefined) {
      this.#workAway(await this.use());
      return true;
    }
    return this.#goOn('done');
  }

  /** After a stop that the developer wanted, the list of the agents keeps the session. */
  public async close(isOwnStop = false): Promise<void> {
    this.#closing ??= this.#closeAll(isOwnStop && this.#isWorking);
    await this.#closing;
  }

  /** The developer is back, and the work goes on for them. */
  async #join(screen: ScreenLink): Promise<OpenedSession> {
    this.#background.stop(true);
    const { id, noteAway } = await this.use();
    noteAway(null);
    // The same way as the news, so nothing can come before what was earlier.
    screen.onEvents(this.#story.events);
    this.asking.moveToScreen();
    return { ...this.#describe(id), history: [], stopReason: undefined };
  }

  async #run(session: UdonSession, work: () => Promise<Outcome>): Promise<Outcome> {
    const turn = work();
    this.#turn = turn;
    let outcome: Outcome = 'failed';
    try {
      outcome = await turn;
      return outcome;
    } finally {
      this.#turn = undefined;
      // A screen gets the end of the turn first, and it can have the next message.
      if (this.#screen === undefined && this.#moving === undefined) {
        if (this.#closing === undefined) {
          noteEnd(session, outcome, this.#story.events);
        }
        void this.#goOn(outcome, true);
      }
    }
  }

  #workAway(session: UdonSession): void {
    session.noteAway('works');
    this.#background.start(session);
  }

  /** The agent asks before each step. */
  async #mayGoOn(): Promise<boolean> {
    if (!(await this.#background.mayGoOn())) {
      return false;
    }
    const session = await this.#opening;
    if (session?.leaveProject !== undefined && this.#screen === undefined) {
      this.#moving ??= this.#leaveProject(session, session.leaveProject);
    }
    return this.#moving === undefined;
  }

  /** Nobody looks at the work, so it must not happen in the folder of the developer. */
  async #leaveProject(session: UdonSession, copy: () => Promise<string>): Promise<void> {
    try {
      const { next, work } = await moveToCopy(session, copy, {
        open: async (resume) => {
          this.#opening = this.#openEarlier(resume);
          return this.#opening;
        },
        story: this.#story,
        waitForTurn: async () => this.#turn,
      });
      void this.#run(next, work);
      this.#moving = undefined;
    } catch (error) {
      this.#moving = undefined;
      await noteNoCopy(this.#opening, error);
      // Somebody can close it already, and that waits for the end of this move.
      void this.close();
    }
  }

  async #stopAtLimit(minutes: number): Promise<void> {
    const session = await this.use();
    session.noteStop(describeLimit(minutes));
    await this.close();
  }

  async #closeAll(isOwnStop: boolean): Promise<void> {
    this.asking.close();
    this.#background.stop(false);
    await this.#moving;
    await closeSession(this.#opening, { isOwnStop, isWorking: this.#turn !== undefined });
    this.#end.resolve(true);
  }

  #describe(id: string): Omit<OpenedSession, 'history' | 'stopReason'> {
    return { id, isWorking: this.#isWorking, waiting: this.#story.waiting };
  }

  /** Without a screen, nobody else gives the agent the messages that it has not read. */
  async #goOn(outcome: Outcome, isAway = false): Promise<boolean> {
    // It has no messages when it never opened.
    const next = outcome === 'done' ? await this.takeUnread().catch(() => []) : [];
    if (next.length > 0 && this.#closing === undefined) {
      this.#workAway(await this.use());
      void this.send(next.join('\n\n'));
      return true;
    }
    if (isAway && this.#closing === undefined) {
      this.#background.end(outcome, this.#story.events);
      // The developer sees the result when they come back.
      const session = await this.#opening;
      await session?.waitForCheck();
    }
    // Somebody can come back in the meantime, and the agent can work for them again.
    if (this.#screen === undefined && this.#turn === undefined) {
      await this.close();
    }
    return this.#closing === undefined;
  }

  async #openEarlier(resume: string): Promise<UdonSession> {
    return this.#open({ mode: this.asking.mode, model: this.#model, resume });
  }
}
