import type { Backend, Conversation, Delivery, ModelChoice, RecipeDialog } from './backend.ts';
import type { MachineState } from './machine-view.ts';
import { PlaceWatch } from './place-watch.ts';
import { Transcript } from './transcript.ts';

export interface TalkEvents {
  readonly onChange: () => void;
  readonly onRecipe: RecipeDialog;
}

/** One session on the screen. It opens the engine with the first message. */
export class Talk {
  public readonly transcript = new Transcript();
  readonly #backend: Backend;
  readonly #onChange: () => void;
  readonly #onRecipe: RecipeDialog;
  /** Messages that the agent could not read in the turn before. */
  readonly #unread: string[] = [];
  readonly #watch = new PlaceWatch();
  /** A session that still closes has the folder, and a new one would not get it. */
  #closing: Promise<void> = Promise.resolve();
  #conversation: Promise<Conversation> | undefined;
  #model: string | undefined;
  #sessionId: string | undefined;
  #isWorking = false;
  #suggestion = '';

  public constructor(
    backend: Backend,
    model: string | undefined,
    { onChange, onRecipe }: TalkEvents,
  ) {
    this.#backend = backend;
    this.#model = model;
    this.#onChange = onChange;
    this.#onRecipe = onRecipe;
  }

  public get isWorking(): boolean {
    return this.#isWorking;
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

  /** Opens an earlier session and shows what was said. */
  public async resume(sessionId: string): Promise<void> {
    this.#sessionId = sessionId;
    // The session keeps its own model.
    this.#model = undefined;
    try {
      const { history } = await this.#open();
      for (const event of history) {
        this.transcript.apply(event);
      }
    } catch (error) {
      this.#fail(error);
    }
    this.#onChange();
  }

  public async say(message: string): Promise<void> {
    this.transcript.say(message, this.#isWorking);
    this.#onChange();
    if (!this.#isWorking) {
      await this.#runTurns(message);
      return;
    }
    const wasRead = await this.#steer(message);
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
    const conversation = await this.#conversation;
    // The agent would read them while it stops, and then say nothing.
    this.#unread.unshift(...(conversation?.takeUnread() ?? []));
    await conversation?.abort();
  }

  /** Stops all work, and gives back the messages that nobody has read. */
  public async stop(): Promise<readonly string[]> {
    const conversation = await this.#conversation;
    const unread = this.#takeUnread(conversation);
    this.transcript.dropWaiting();
    await conversation?.abort();
    return unread;
  }

  /** Gives a file that waits the text of one side. */
  public async settle(file: string, choice: 'agent' | 'developer'): Promise<void> {
    try {
      const conversation = await this.#open();
      await conversation.settleFile(file, choice);
      this.transcript.note(`${file} has ${choice === 'agent' ? "the agent's" : 'your'} text now.`);
    } catch (error) {
      this.#fail(error);
    }
    this.#onChange();
  }

  /** Finds what the project does not have yet. Gives nothing when there is nothing to bring. */
  public async prepareDelivery(): Promise<Delivery | undefined> {
    try {
      const conversation = await this.#open();
      const delivery = await conversation.prepareDelivery();
      if (delivery === undefined) {
        this.transcript.note('This session works in your project itself, so it has all files.');
      } else if (delivery.files.length + delivery.apart.length === 0) {
        this.transcript.note('Your project has all of this work already.');
      } else {
        return delivery;
      }
    } catch (error) {
      this.#fail(error);
    }
    this.#onChange();
    return undefined;
  }

  public async bring({ apart, bring, files }: Delivery): Promise<void> {
    try {
      const left = await bring();
      const count = files.length - left.length;
      const lines = [
        `Your project has ${count} ${count === 1 ? 'file' : 'files'} from this copy now.`,
      ];
      if (left.length > 0) {
        lines.push(`Something private is in the way of these: ${left.join(', ')}`);
      }
      if (apart.length > 0) {
        lines.push(`You changed these too, and yours stayed: ${apart.join(', ')}`);
      }
      this.transcript.note(lines.join('\n'));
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
    try {
      await this.#watch.look(await this.#open());
      return true;
    } catch (error) {
      this.#fail(error);
      this.#onChange();
      return false;
    }
  }

  /** Opens a server of the sandbox on this computer, and gives its port there. */
  public async openPort(port: number): Promise<number | undefined> {
    try {
      const conversation = await this.#open();
      return await conversation.openPort(port);
    } catch (error) {
      this.#fail(error);
      this.#onChange();
      return undefined;
    }
  }

  /** Goes on with another model. The conversation stays. */
  public async use(model: ModelChoice): Promise<void> {
    this.#model = model.id;
    this.transcript.setModel(model);
    try {
      const conversation = await this.#conversation;
      conversation?.keepServers();
    } catch {
      // It never opened, so it has no servers.
    }
    await this.close();
  }

  public async close(): Promise<void> {
    const open = this.#conversation;
    this.#conversation = undefined;
    this.#closing = closeQuietly(open);
    await this.#closing;
  }

  /** Opens only when another session has closed. */
  public startAfter(closing: Promise<void>): void {
    this.#closing = closing;
  }

  #takeUnread(conversation: Conversation | undefined): readonly string[] {
    return [...(conversation?.takeUnread() ?? []), ...this.#unread.splice(0)];
  }

  async #steer(message: string): Promise<boolean> {
    try {
      const conversation = await this.#conversation;
      return conversation?.steer(message) ?? false;
    } catch {
      return false;
    }
  }

  async #runTurns(...messages: readonly string[]): Promise<void> {
    let next = messages;
    let outcome = '';
    this.#isWorking = true;
    this.#suggestion = '';
    this.#onChange();
    void this.#watch.follow(
      async () => this.#open(),
      () => this.#isWorking,
    );
    while (next.length > 0) {
      outcome = await this.#runTurn(next.join('\n\n'));
      next = outcome === 'failed' ? [] : this.#takeUnread(await this.#conversation);
    }
    this.#isWorking = false;
    this.#onChange();
    if (outcome === 'done') {
      await this.#suggest();
    }
  }

  async #suggest(): Promise<void> {
    const conversation = await this.#conversation;
    const suggestion = await conversation?.suggest();
    // The developer can be faster.
    if (!this.#isWorking) {
      this.#suggestion = suggestion ?? '';
    }
  }

  async #runTurn(message: string): Promise<string> {
    try {
      const conversation = await this.#open();
      this.#sessionId = conversation.id;
      return await conversation.send(message);
    } catch (error) {
      this.#fail(error);
      return 'failed';
    }
  }

  async #open(): Promise<Conversation> {
    this.#conversation ??= this.#start();
    try {
      return await this.#conversation;
    } catch (error) {
      // The next message tries again, for example after a sign-in.
      this.#conversation = undefined;
      throw error;
    }
  }

  async #start(): Promise<Conversation> {
    await this.#closing;
    const options = { model: this.#model, onRecipe: this.#onRecipe, session: this.#sessionId };
    return this.#backend.open(options, (event) => {
      this.transcript.apply(event);
      this.#onChange();
    });
  }

  #fail(error: unknown): void {
    this.transcript.note(error instanceof Error ? error.message : String(error), true);
  }
}

async function closeQuietly(open: Promise<Conversation> | undefined): Promise<void> {
  try {
    const conversation = await open;
    await conversation?.close();
  } catch {
    // It never opened, and the chat says why.
  }
}
