import type { CallQuestion, Mode, UdonEvent } from '@udon/events';

import type {
  Backend,
  Conversation,
  KnownPlace,
  Move,
  OpenOptions,
  OpenStep,
  RecipeDialog,
} from './backend.ts';

export interface ConnectionEvents {
  /** `signal` takes the question back. */
  readonly onCall: (question: CallQuestion, signal: AbortSignal) => Promise<boolean>;
  readonly onEvent: (event: UdonEvent) => void;
  readonly onRecipe: RecipeDialog;
  readonly onServer: OpenOptions['onServer'];
  /** `signal` takes the question back. */
  readonly onRemote: (place: string, signal: AbortSignal) => Promise<boolean>;
  /** What the agents may do without the developer now. */
  readonly readMode: () => Mode;
}

export interface Opening {
  /** Missing before the first step. */
  readonly step?: OpenStep;
  /** Missing when the session opens where it was. */
  readonly movesTo?: string;
}

/** Opens the engine of one session when somebody needs it, and opens it again after a change. */
export class Connection {
  public model: string | undefined;
  public sessionId: string | undefined;
  readonly #backend: Backend;
  readonly #events: ConnectionEvents;
  #moveTo: Move | undefined;
  #opening: Opening | undefined;
  /** A session that still closes has the folder, and a new one would not get it. */
  #closing: Promise<void> = Promise.resolve();
  #conversation: Promise<Conversation> | undefined;
  #isStarting = false;
  /** Ends the questions of a session that opens, because nobody waits for it any more. */
  #asking = new AbortController();

  public constructor(backend: Backend, model: string | undefined, events: ConnectionEvents) {
    this.#backend = backend;
    this.model = model;
    this.#events = events;
  }

  /** The session opens now, and nobody can use it yet. */
  public get isStarting(): boolean {
    return this.#isStarting;
  }

  /** What the developer waits for. Missing when nothing opens. */
  public get opening(): Opening | undefined {
    return this.#opening;
  }

  /** The conversation that is open, or that opens now. Missing when there is none. */
  public async findCurrent(): Promise<Conversation | undefined> {
    try {
      return await this.#conversation;
    } catch {
      // Who opened it says why it failed.
      return undefined;
    }
  }

  public async open(): Promise<Conversation> {
    this.#conversation ??= this.#start();
    const opening = this.#conversation;
    try {
      return await opening;
    } catch (error) {
      // The next message tries again, for example after a sign-in.
      this.#conversation = undefined;
      throw error;
    }
  }

  /** The id of the session. A new one gets it when it opens. */
  public async findId(): Promise<string> {
    const { id } = await this.open();
    return id;
  }

  /** A new session opens there. */
  public startIn(place: string): void {
    this.#moveTo = { dropsWork: false, place };
  }

  /** Opens the same session in another place. After a failure, it opens where it was. */
  public async move({ id, name }: KnownPlace, dropsWork: boolean): Promise<Conversation> {
    const before = this.#moveTo;
    // A message can come while the old place closes, and it has to go to the new one.
    this.#moveTo = { dropsWork, place: id };
    this.#opening = { movesTo: name };
    try {
      await this.close();
      const conversation = await this.open();
      // The yes of the developer was only for the work that they saw.
      this.#moveTo = { dropsWork: false, place: id };
      return conversation;
    } catch (error) {
      this.#moveTo = before;
      throw error;
    } finally {
      this.#opening = undefined;
    }
  }

  /** Gives the agent a message while it works. Gives false when it does not take one now. */
  public async steer(message: string): Promise<boolean> {
    try {
      const conversation = await this.#conversation;
      return (await conversation?.steer(message)) ?? false;
    } catch {
      return false;
    }
  }

  public async close(): Promise<void> {
    const open = this.#conversation;
    this.#conversation = undefined;
    this.#asking.abort();
    this.#closing = closeQuietly(open);
    await this.#closing;
  }

  /** The session goes on with this model. One without a message has nothing to keep, so it closes. */
  public async changeModel(model: string, isNew: boolean): Promise<void> {
    this.model = model;
    try {
      const conversation = isNew ? undefined : await this.#conversation;
      if (conversation !== undefined) {
        await conversation.changeModel(model);
        return;
      }
    } catch {
      // It broke. The next message opens it again, with the new model.
    }
    await this.close();
  }

  /** Leaves the session. Gives true when it goes on without a screen. */
  public async leave(): Promise<boolean> {
    try {
      const conversation = await this.#conversation;
      return (await conversation?.leave()) ?? false;
    } catch {
      return false;
    }
  }

  /** Opens only when another session has closed. */
  public startAfter(closing: Promise<void>): void {
    this.#closing = closing;
  }

  async #start(): Promise<Conversation> {
    this.#isStarting = true;
    try {
      const conversation = await this.#ask();
      void this.#follow(conversation);
      return conversation;
    } finally {
      this.#isStarting = false;
    }
  }

  /** The process of a session can break. The next message opens the session again. */
  async #follow(conversation: Conversation): Promise<void> {
    await conversation.ended;
    if ((await this.#conversation) === conversation) {
      this.#conversation = undefined;
      this.#asking.abort();
    }
  }

  async #ask(): Promise<Conversation> {
    await this.#closing;
    const { onCall, onEvent, onRecipe, onRemote, onServer, readMode } = this.#events;
    const asking = new AbortController();
    this.#asking = asking;
    const { movesTo } = this.#opening ?? {};
    const target = movesTo === undefined ? {} : { movesTo };
    this.#opening = target;
    try {
      return await this.#backend.open(
        {
          mode: readMode(),
          model: this.model,
          moveTo: this.#moveTo,
          onCall: async (question, signal) =>
            onCall(question, AbortSignal.any([signal, asking.signal])),
          onRecipe,
          onRemote: async (place, signal = asking.signal) =>
            onRemote(place, AbortSignal.any([signal, asking.signal])),
          onServer,
          onStep: (step) => {
            // After a change of the model, the session opens again and nobody waits for a step.
            if (this.#isStarting) {
              this.#opening = { ...target, step };
            }
          },
          session: this.sessionId,
        },
        onEvent,
      );
    } finally {
      this.#opening = undefined;
    }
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
