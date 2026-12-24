import type { UdonEvent } from '@udon/events';

import type { Backend, Conversation, Move, RecipeDialog } from './backend.ts';

export interface ConnectionEvents {
  readonly onEvent: (event: UdonEvent) => void;
  readonly onRecipe: RecipeDialog;
  /** `signal` takes the question back. */
  readonly onRemote: (place: string, signal: AbortSignal) => Promise<boolean>;
}

/** Opens the engine of one session when somebody needs it, and opens it again after a change. */
export class Connection {
  public model: string | undefined;
  public sessionId: string | undefined;
  readonly #backend: Backend;
  readonly #events: ConnectionEvents;
  #moveTo: Move | undefined;
  /** A session that still closes has the folder, and a new one would not get it. */
  #closing: Promise<void> = Promise.resolve();
  #conversation: Promise<Conversation> | undefined;
  /** Ends the questions of a session that opens, because nobody waits for it any more. */
  #opening = new AbortController();

  public constructor(backend: Backend, model: string | undefined, events: ConnectionEvents) {
    this.#backend = backend;
    this.model = model;
    this.#events = events;
  }

  /** The conversation that is open now. */
  public get current(): Promise<Conversation> | undefined {
    return this.#conversation;
  }

  public async open(): Promise<Conversation> {
    this.#conversation ??= this.#start();
    try {
      return await this.#conversation;
    } catch (error) {
      // The next message tries again, for example after a sign-in.
      this.#conversation = undefined;
      throw error;
    }
  }

  /** Opens the same session in another place. After a failure, it opens where it was. */
  public async move(moveTo: Move): Promise<Conversation> {
    const before = this.#moveTo;
    await this.close();
    this.#moveTo = moveTo;
    try {
      const conversation = await this.open();
      // The yes of the developer was only for the work that they saw.
      this.#moveTo = { ...moveTo, dropsWork: false };
      return conversation;
    } catch (error) {
      this.#moveTo = before;
      throw error;
    }
  }

  public async close(): Promise<void> {
    const open = this.#conversation;
    this.#conversation = undefined;
    this.#opening.abort();
    this.#closing = closeQuietly(open);
    await this.#closing;
  }

  /** Opens only when another session has closed. */
  public startAfter(closing: Promise<void>): void {
    this.#closing = closing;
  }

  async #start(): Promise<Conversation> {
    await this.#closing;
    const { onEvent, onRecipe, onRemote } = this.#events;
    const opening = new AbortController();
    this.#opening = opening;
    return this.#backend.open(
      {
        model: this.model,
        moveTo: this.#moveTo,
        onRecipe,
        onRemote: async (place) => onRemote(place, opening.signal),
        session: this.sessionId,
      },
      onEvent,
    );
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
