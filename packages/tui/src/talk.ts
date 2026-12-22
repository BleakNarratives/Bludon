import type { Backend, Conversation, ModelChoice } from "./backend.ts";
import { Transcript } from "./transcript.ts";

/** One session on the screen. It opens the engine with the first message. */
export class Talk {
  public readonly transcript = new Transcript();
  readonly #backend: Backend;
  readonly #onChange: () => void;
  /** Messages that the agent could not read in the turn before. */
  readonly #unread: string[] = [];
  #conversation: Promise<Conversation> | undefined;
  #model: string | undefined;
  #sessionId: string | undefined;
  #isWorking = false;
  #suggestion = "";

  public constructor(backend: Backend, model: string | undefined, onChange: () => void) {
    this.#backend = backend;
    this.#model = model;
    this.#onChange = onChange;
  }

  public get isWorking(): boolean {
    return this.#isWorking;
  }

  /** The most logical next message. Empty when there is none. */
  public get suggestion(): string {
    return this.#suggestion;
  }

  public get isNew(): boolean {
    return !this.transcript.items.some((item) => item.kind === "message");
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

  public async stop(): Promise<void> {
    const conversation = await this.#conversation;
    await conversation?.abort();
  }

  /** Goes on with another model. The conversation stays. */
  public async use(model: ModelChoice): Promise<void> {
    this.#model = model.id;
    this.transcript.setModel(model);
    await this.close();
  }

  public async close(): Promise<void> {
    const open = this.#conversation;
    this.#conversation = undefined;
    try {
      const conversation = await open;
      await conversation?.close();
    } catch {
      // It never opened, and the chat says why.
    }
  }

  async #steer(message: string): Promise<boolean> {
    try {
      const conversation = await this.#conversation;
      return (await conversation?.steer(message)) ?? false;
    } catch {
      return false;
    }
  }

  async #runTurns(...messages: readonly string[]): Promise<void> {
    let next = messages;
    let outcome = "";
    this.#isWorking = true;
    this.#suggestion = "";
    this.#onChange();
    while (next.length > 0) {
      outcome = await this.#runTurn(next.join("\n\n"));
      // After a stop, the developer decides what comes next.
      next = outcome === "done" ? this.#unread.splice(0) : [];
    }
    this.#isWorking = false;
    this.#onChange();
    if (outcome === "done") {
      await this.#suggest();
    }
  }

  async #suggest(): Promise<void> {
    const conversation = await this.#conversation;
    const suggestion = await conversation?.suggest();
    // The developer can be faster.
    if (!this.#isWorking) {
      this.#suggestion = suggestion ?? "";
    }
  }

  async #runTurn(message: string): Promise<string> {
    try {
      const conversation = await this.#open();
      this.#sessionId = conversation.id;
      return await conversation.send(message);
    } catch (error) {
      this.#fail(error);
      return "failed";
    }
  }

  async #open(): Promise<Conversation> {
    this.#conversation ??= this.#backend.open(
      { model: this.#model, session: this.#sessionId },
      (event) => {
        this.transcript.apply(event);
        this.#onChange();
      },
    );
    try {
      return await this.#conversation;
    } catch (error) {
      // The next message tries again, for example after a sign-in.
      this.#conversation = undefined;
      throw error;
    }
  }

  #fail(error: unknown): void {
    this.transcript.note(error instanceof Error ? error.message : String(error), true);
  }
}
