import { WorkLeftError } from '@udon/events';

import type {
  Backend,
  Conversation,
  Delivery,
  KnownPlace,
  ModelChoice,
  RecipeDialog,
} from './backend.ts';
import { Connection } from './connection.ts';
import type { ConnectionEvents, Opening } from './connection.ts';
import { describeBrought, describeNothingToBring } from './describe-brought.ts';
import type { MachineState } from './machine-view.ts';
import { PlaceWatch } from './place-watch.ts';
import { Transcript } from './transcript.ts';

export interface TalkEvents {
  readonly onChange: () => void;
  readonly onRecipe: RecipeDialog;
  readonly onRemote: ConnectionEvents['onRemote'];
}

/** One session on the screen. It opens the engine with the first message. */
export class Talk {
  public readonly transcript = new Transcript();
  readonly #connection: Connection;
  readonly #onChange: () => void;
  /** Messages that the agent could not read in the turn before. */
  readonly #unread: string[] = [];
  #watch = new PlaceWatch();
  #resuming: Promise<void> | undefined;
  #isWorking = false;
  #suggestion = '';

  public constructor(
    backend: Backend,
    model: string | undefined,
    { onChange, onRecipe, onRemote }: TalkEvents,
  ) {
    this.#onChange = onChange;
    this.#connection = new Connection(backend, model, {
      onEvent: (event) => {
        this.transcript.apply(event);
        onChange();
      },
      onRecipe,
      onRemote,
    });
  }

  public get isWorking(): boolean {
    return this.#isWorking;
  }

  /** What the developer waits for until the session is open. */
  public get opening(): Opening | undefined {
    return this.#connection.opening;
  }

  /** The most logical next message. Empty when there is none. */
  public get suggestion(): string {
    return this.#suggestion;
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
    return this.isNew ? undefined : this.#connection.sessionId;
  }

  /** Opens an earlier session and shows what was said. It keeps its own model without `model`. */
  public async resume(sessionId: string, model?: string): Promise<void> {
    this.#connection.sessionId = sessionId;
    this.#connection.model = model;
    this.#resuming = this.#showHistory();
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
    this.transcript.say(message, this.#isWorking);
    this.#onChange();
    if (!this.#isWorking) {
      await this.#runTurns(message);
      return;
    }
    const wasRead = await this.#connection.steer(message);
    if (wasRead) {
      return;
    }
    this.#unread.push(message);
    if (!this.isWorking) {
      await this.#runTurns(...this.#unread.splice(0));
    }
  }

  /** Stops the step that runs now. A message that waits comes next, else the developer decides. */
  public async interrupt(): Promise<void> {
    const conversation = await this.#connection.current;
    // The agent would read them while it stops, and then say nothing.
    this.#unread.unshift(...(conversation?.takeUnread() ?? []));
    await conversation?.abort();
  }

  /** Stops all work, and gives back the messages that nobody has read. */
  public async stop(): Promise<readonly string[]> {
    const conversation = await this.#connection.current;
    const unread = this.#takeUnread(conversation);
    this.transcript.dropWaiting();
    await conversation?.abort();
    return unread;
  }

  /** Gives a file that waits the text of one side. */
  public async settle(file: string, choice: 'agent' | 'developer'): Promise<void> {
    await this.#ask(async (conversation) => {
      await conversation.settleFile(file, choice);
      this.transcript.note(`${file} has ${choice === 'agent' ? "the agent's" : 'your'} text now.`);
    });
    this.#onChange();
  }

  /** Finds what the project does not have yet. Gives nothing when there is nothing to bring. */
  public async prepareDelivery(): Promise<Delivery | undefined> {
    return this.#ask(async (conversation) => {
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
    return (await this.#ask(async (opened) => this.#watch.look(opened))) !== undefined;
  }

  /** Opens a server of the sandbox on this computer, and gives its port there. */
  public async openPort(port: number): Promise<number | undefined> {
    return this.#ask(async (conversation) => conversation.openPort(port));
  }

  /** Closes it on this computer. The server goes on in the sandbox. */
  public async closePort(port: number): Promise<void> {
    await this.#ask(async (conversation) => conversation.closePort(port));
  }

  /** Goes on with another model. The conversation stays. */
  public async use(model: ModelChoice): Promise<void> {
    this.#connection.model = model.id;
    this.transcript.setModel(model);
    try {
      const conversation = await this.#connection.current;
      conversation?.keepServers();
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
      const conversation = await this.#connection.move(place, dropsWork);
      this.transcript.note(`This session works in ${place.name} now. Your files are there.`);
      this.#watch = new PlaceWatch();
      await this.#watch.look(conversation);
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

  /** Opens only when another session has closed. */
  public startAfter(closing: Promise<void>): void {
    this.#connection.startAfter(closing);
  }

  async #showHistory(): Promise<void> {
    try {
      const { history } = await this.#connection.open();
      for (const event of history) {
        this.transcript.apply(event);
      }
    } catch (error) {
      this.#fail(error);
    }
    this.#onChange();
  }

  #takeUnread(conversation: Conversation | undefined): readonly string[] {
    return [...(conversation?.takeUnread() ?? []), ...this.#unread.splice(0)];
  }

  async #runTurns(...messages: readonly string[]): Promise<void> {
    let next = messages;
    let outcome = '';
    this.#isWorking = true;
    this.#suggestion = '';
    this.#onChange();
    void this.#watch.follow(
      async () => this.#connection.open(),
      () => this.#isWorking,
    );
    while (next.length > 0) {
      outcome = await this.#runTurn(next.join('\n\n'));
      next = outcome === 'failed' ? [] : this.#takeUnread(await this.#connection.current);
    }
    this.#isWorking = false;
    this.#onChange();
    if (outcome === 'done') {
      await this.#suggest();
    }
  }

  async #suggest(): Promise<void> {
    const conversation = await this.#connection.current;
    const suggestion = await conversation?.suggest();
    // The developer can be faster.
    if (!this.#isWorking) {
      this.#suggestion = suggestion ?? '';
    }
  }

  async #runTurn(message: string): Promise<string> {
    try {
      const conversation = await this.#connection.open();
      this.#connection.sessionId = conversation.id;
      return await conversation.send(message);
    } catch (error) {
      this.#fail(error);
      return 'failed';
    }
  }

  /** The chat says what went wrong, and then this gives nothing. */
  async #ask<Answer>(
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

  #fail(error: unknown): void {
    this.transcript.note(error instanceof Error ? error.message : String(error), true);
  }
}
