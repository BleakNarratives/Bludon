import type { Conversation } from './backend.ts';
import type { Connection } from './connection.ts';

export interface TurnEvents {
  readonly onChange: () => void;
  readonly onFail: (error: unknown) => void;
  readonly onStart: () => void;
}

/** The turns of one session, one after the other. What the agent has not read starts the next one. */
export class Turns {
  readonly #connection: Connection;
  readonly #events: TurnEvents;
  /** Messages that the agent could not read in the turn before. */
  readonly #unread: string[] = [];
  /** The commands of the developer that run next to the agent. */
  readonly #commands = new Set<Promise<string>>();
  #isWorking = false;
  /** The developer said yes to the flow while the turn before it still closed. A stop takes it back. */
  #hasYes = false;
  #suggestion = '';

  public constructor(connection: Connection, events: TurnEvents) {
    this.#connection = connection;
    this.#events = events;
  }

  public get isWorking(): boolean {
    return this.#isWorking;
  }

  /** The most logical next message. Empty when there is none. */
  public get suggestion(): string {
    return this.#suggestion;
  }

  /** Gives the agent a message, in the turn that runs or in a new one. */
  public async say(message: string): Promise<void> {
    if (this.#isWorking) {
      const wasRead = await this.#connection.steer(message);
      if (wasRead) {
        return;
      }
    }
    this.#unread.push(message);
    // The turn can have ended while the agent was asked.
    if (!this.isWorking) {
      const messages = this.#unread.splice(0);
      await this.follow(async () => this.#send(messages));
    }
  }

  /** Runs a command of the developer, next to the agent when it works. What they write then waits. */
  public async run(command: string): Promise<void> {
    const run = async (): Promise<string> => {
      const conversation = await this.#connection.open();
      this.#connection.sessionId = conversation.id;
      await conversation.runCommand(command);
      return 'ran';
    };
    if (!this.#isWorking) {
      await this.follow(run);
      return;
    }
    const running = this.#run(run);
    this.#commands.add(running);
    await running;
    this.#commands.delete(running);
  }

  /** The jobs of the project go on. The message `/flow <request>` starts them. */
  public async goOnWithFlow(): Promise<void> {
    if (this.#isWorking) {
      this.#hasYes = true;
      return;
    }
    await this.follow(async () => {
      const conversation = await this.#connection.open();
      return conversation.runFlow({ kind: 'go-on' });
    });
  }

  /** Stops the step that runs now. The messages wait for the next turn. */
  public async interrupt(): Promise<void> {
    this.#hasYes = false;
    const conversation = await this.#connection.findCurrent();
    // The agent would read them while it stops, and then say nothing.
    this.#unread.unshift(...((await conversation?.takeUnread()) ?? []));
    await conversation?.abort();
  }

  /** Gives back the messages that nobody has read. */
  public async takeBack(): Promise<readonly string[]> {
    this.#hasYes = false;
    return this.#takeUnread(await this.#connection.findCurrent());
  }

  public async abort(): Promise<void> {
    const conversation = await this.#connection.findCurrent();
    await conversation?.abort();
  }

  /**
   * Follows one turn, and then gives the agent what it has not read. The turn of another screen
   * gets no suggestion here, because each one costs a call.
   */
  public async follow(turn: () => Promise<string>, isOwn = true): Promise<void> {
    this.#isWorking = true;
    this.#suggestion = '';
    this.#events.onStart();
    let outcome = await this.#run(turn);
    for (;;) {
      // What nobody read before a failure goes with the next message of the developer.
      const next =
        outcome === 'failed' ? [] : await this.#takeUnread(await this.#connection.findCurrent());
      if (next.length > 0) {
        // The yes was for the work before these messages.
        this.#hasYes = false;
        outcome = await this.#run(async () => this.#send(next));
      } else if (this.#commands.size > 0) {
        const unread = this.#unread.length;
        // Esc still has something to stop.
        await Promise.all(this.#commands);
        // The developer wrote again while the command ran.
        outcome = this.#unread.length > unread ? 'waited' : outcome;
      } else {
        break;
      }
    }
    this.#isWorking = false;
    this.#events.onChange();
    await this.#goOn(outcome === 'done' && isOwn);
  }

  /** What comes after a turn: the flow when the developer said yes already, else a suggestion. */
  async #goOn(maySuggest: boolean): Promise<void> {
    if (this.#hasYes) {
      this.#hasYes = false;
      await this.goOnWithFlow();
    } else if (maySuggest) {
      await this.#suggest();
    }
  }

  async #takeUnread(conversation: Conversation | undefined): Promise<readonly string[]> {
    const unread = (await conversation?.takeUnread()) ?? [];
    return [...unread, ...this.#unread.splice(0)];
  }

  async #suggest(): Promise<void> {
    const conversation = await this.#connection.findCurrent();
    const suggestion = await conversation?.suggest();
    // The developer can be faster.
    if (!this.#isWorking) {
      this.#suggestion = suggestion ?? '';
    }
  }

  async #run(turn: () => Promise<string>): Promise<string> {
    try {
      return await turn();
    } catch (error) {
      this.#events.onFail(error);
      return 'failed';
    }
  }

  /** No agent got the messages when nothing opens. They go with the next one. */
  async #open(messages: readonly string[]): Promise<Conversation> {
    try {
      return await this.#connection.open();
    } catch (error) {
      this.#unread.unshift(...messages);
      throw error;
    }
  }

  async #send(messages: readonly string[]): Promise<string> {
    const conversation = await this.#open(messages);
    this.#connection.sessionId = conversation.id;
    return conversation.send(messages.join('\n\n'));
  }
}
