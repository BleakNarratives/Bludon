import { WorkLeftError } from '@udon/events';
import type { Mode } from '@udon/events';

import type { Backend, Conversation, Delivery, KnownPlace, ModelChoice } from './backend.ts';
import { Connection } from './connection.ts';
import type { ConnectionEvents, Opening } from './connection.ts';
import { describeBrought, describeNothingToBring } from './describe-brought.ts';
import type { MachineState } from './machine-view.ts';
import { PlaceWatch } from './place-watch.ts';
import { SessionName } from './session-name.ts';
import { Transcript } from './transcript.ts';
import { Turns } from './turns.ts';

export interface TalkEvents extends Omit<ConnectionEvents, 'onEvent'> {
  readonly onChange: () => void;
}

/** One session on the screen. It opens the engine with the first message. */
export class Talk {
  public readonly name: SessionName;
  public readonly transcript = new Transcript();
  readonly #connection: Connection;
  readonly #onChange: () => void;
  readonly #turns: Turns;
  #watch = new PlaceWatch();
  #resuming: Promise<void> | undefined;
  #isStopping = false;

  public constructor(
    backend: Backend,
    model: string | undefined,
    { onChange, ...dialogs }: TalkEvents,
  ) {
    this.#onChange = onChange;
    this.#connection = new Connection(backend, model, {
      ...dialogs,
      onEvent: (event) => {
        this.transcript.apply(event);
        void this.#watch.hear(event, this.#connection, this.isWorking);
        onChange();
      },
    });
    this.name = new SessionName(
      backend,
      async () => this.sessionId ?? (this.isNew ? undefined : this.#connection.findId()),
    );
    this.#turns = new Turns(this.#connection, {
      onChange,
      onFail: (error) => {
        this.#fail(error);
      },
      onStart: () => {
        void this.name.saveLater();
        onChange();
        void this.#watch.follow(
          async () => this.#connection.open(),
          () => this.isWorking,
        );
      },
    });
  }

  public get isWorking(): boolean {
    return this.#turns.isWorking;
  }

  /** Somebody asked for the end of the work, and it did not come yet. */
  public get isStopping(): boolean {
    return this.#isStopping;
  }

  /** The session opens now. A sandbox can need minutes for that. */
  public get isStarting(): boolean {
    return this.#connection.isStarting;
  }

  /** What the developer waits for until the session is open. */
  public get opening(): Opening | undefined {
    return this.#connection.opening;
  }

  /** The most logical next message. Empty when there is none. */
  public get suggestion(): string {
    return this.#turns.suggestion;
  }

  /** What the machine of the session said until now. */
  public get machine(): MachineState {
    return { history: this.#watch.history, place: this.#watch.place };
  }

  public get isNew(): boolean {
    return !this.transcript.items.some((item) => item.kind === 'message');
  }

  /** What opens this session again. Missing until the agent got a message. */
  public get sessionId(): string | undefined {
    return this.isNew && this.#resuming === undefined ? undefined : this.#connection.sessionId;
  }

  /** Opens an earlier session and shows what was said. It keeps its own model without `model`. */
  public async resume(sessionId: string, model?: string): Promise<void> {
    this.#connection.sessionId = sessionId;
    this.#connection.model = model;
    this.#resuming = this.#showHistory();
    await this.name.load(sessionId);
    await this.#resuming;
    this.#resuming = undefined;
  }

  public async say(message: string): Promise<void> {
    if (this.#resuming !== undefined) {
      // It waits below what was said before.
      this.transcript.say(message, true);
      this.#onChange();
      await this.#resuming;
      this.transcript.dropWaiting();
    }
    this.transcript.say(message, this.isWorking);
    this.#onChange();
    await this.#turns.say(message);
  }

  /** Says yes to the job of a flow that waits, or lets the one that stopped end its work. */
  public async goOnWithFlow(): Promise<void> {
    await this.#turns.goOnWithFlow();
  }

  /** Stops the step that runs now. A message that waits comes next, else the developer decides. */
  public async interrupt(): Promise<void> {
    await this.#turns.interrupt();
  }

  /** Stops all work, and gives back the messages that nobody has read. */
  public async stop(): Promise<readonly string[]> {
    this.#isStopping = true;
    try {
      const unread = await this.#turns.takeBack();
      this.transcript.dropWaiting();
      await this.#turns.abort();
      return unread;
    } finally {
      this.#isStopping = false;
    }
  }

  /** Gives a file that waits the text of one side. */
  public async settle(file: string, choice: 'agent' | 'developer'): Promise<void> {
    await this.ask(async (conversation) => {
      await conversation.settleFile(file, choice);
      this.transcript.note(`${file} has ${choice === 'agent' ? "the agent's" : 'your'} text now.`);
    });
    this.#onChange();
  }

  /** Finds what the project does not have yet. Gives nothing when there is nothing to bring. */
  public async prepareDelivery(): Promise<Delivery | undefined> {
    return this.ask(async (conversation) => {
      const delivery = await conversation.prepareDelivery();
      const reason = describeNothingToBring(delivery);
      if (reason !== undefined) {
        this.transcript.note(reason);
        this.#onChange();
      }
      return reason === undefined ? delivery : undefined;
    });
  }

  public async bring(delivery: Delivery): Promise<void> {
    try {
      const left = await delivery.bring();
      this.transcript.note(describeBrought(delivery, left));
    } catch (error) {
      this.#fail(error);
    }
    this.#onChange();
  }

  /**
   * Asks the machine of the session. It opens the session when nobody has, because only then does
   * its place exist. Gives false when that did not work.
   */
  public async lookAtMachine(): Promise<boolean> {
    return (await this.ask(async (opened) => this.#watch.look(opened))) !== undefined;
  }

  /** The developer opened the note, so it does not come again. */
  public async readSideNote(): Promise<void> {
    const conversation = await this.#connection.findCurrent();
    await conversation?.readSideNote();
  }

  /** Tells the session that is open. One that opens later asks for the mode itself. */
  public async setMode(mode: Mode): Promise<void> {
    const conversation = await this.#connection.findCurrent();
    await conversation?.setMode(mode);
  }

  /** The chat says what went wrong, and then this gives nothing. */
  public async ask<Answer>(
    question: (conversation: Conversation) => Promise<Answer>,
  ): Promise<Answer | undefined> {
    try {
      return await question(await this.#connection.open());
    } catch (error) {
      this.#fail(error);
      this.#onChange();
      return undefined;
    }
  }

  /** Goes on with another model. The conversation stays. */
  public async use(model: ModelChoice): Promise<void> {
    this.#connection.model = model.id;
    this.transcript.setModel(model);
    try {
      const conversation = await this.#connection.findCurrent();
      await conversation?.keepServers();
    } catch {
      // It never opened, so it has no servers.
    }
    await this.close();
  }

  /**
   * Goes on in another place. The conversation stays. When the old sandbox has work that would be
   * lost, nothing moves, and this gives the error that names it.
   */
  public async move(place: KnownPlace, dropsWork: boolean): Promise<WorkLeftError | undefined> {
    try {
      await this.#connection.move(place, dropsWork);
      this.transcript.note(`This session works in ${place.name} now. Your files are there.`);
      this.#watch = new PlaceWatch();
      // The move is done, also when the new machine is too busy to answer.
      await this.#watch.glance(this.#connection, false);
      return undefined;
    } catch (error) {
      if (error instanceof WorkLeftError) {
        return error;
      }
      this.transcript.stopSteps();
      this.#fail(error);
      return undefined;
    } finally {
      this.#onChange();
    }
  }

  public async close(): Promise<void> {
    await this.#connection.close();
    this.transcript.stopSteps();
  }

  /** Leaves the session. Gives true when the agent goes on without a screen. */
  public async leave(): Promise<boolean> {
    return this.#connection.leave();
  }

  /** Opens only when another session has closed. */
  public startAfter(closing: Promise<void>): void {
    this.#connection.startAfter(closing);
  }

  async #showHistory(): Promise<void> {
    try {
      const conversation = await this.#connection.open();
      for (const event of conversation.history) {
        this.transcript.apply(event);
      }
      // The card of a flow says the same, and how it goes on.
      const isPaused = !conversation.isWorking && this.transcript.showFlow();
      if (conversation.stopReason !== undefined && !isPaused) {
        this.transcript.note(`${conversation.stopReason} Write to go on.`);
      }
      if (conversation.isWorking) {
        this.#join(conversation);
      }
      void this.#watch.glance(this.#connection, conversation.isWorking);
    } catch (error) {
      this.#fail(error);
    }
    this.#onChange();
  }

  /** The agent worked without a screen, and this one follows it from now on. */
  #join({ waitForTurn, waiting }: Conversation): void {
    for (const { answer, text } of waiting) {
      this.transcript.say(text, true);
      if (answer !== undefined) {
        this.transcript.apply(answer);
      }
    }
    void this.#turns.follow(waitForTurn);
  }

  #fail(error: unknown): void {
    this.transcript.note(error instanceof Error ? error.message : String(error), true);
  }
}
