import { WorkLeftError } from '@udon/events';
import type { Mode, Outcome } from '@udon/events';
import type { CheckOrder, FileChoice, FlowOrder, Place, UdonSession } from '@udon/session';
import { RpcTarget } from 'capnweb';
import type { RpcStub } from 'capnweb';

import type { LiveSession } from './live.ts';
import type {
  Closing,
  OpenedSession,
  ScreenLink,
  SessionStatus,
  WantedSession,
  WorkLeft,
} from './protocol.ts';

/** What one connection can do with the session. A screen can only call what stands here. */
export class Door extends RpcTarget {
  readonly #live: LiveSession;
  #screen: ScreenLink | undefined;

  public constructor(live: LiveSession) {
    super();
    this.#live = live;
  }

  public async open(
    wanted: WantedSession,
    link: RpcStub<ScreenLink>,
  ): Promise<Closing | OpenedSession | WorkLeft> {
    const screen = keep(link);
    // The terminal can close while the session opens.
    this.#screen = screen;
    try {
      const opened = await this.#live.open(wanted, screen);
      // Only now is it sure that this screen has the session.
      this.#live.asking.setMode(wanted.mode);
      return opened;
    } catch (error) {
      if (error instanceof WorkLeftError) {
        return { workLeft: error.files };
      }
      throw error;
    }
  }

  public readStatus(): SessionStatus {
    return this.#live.status;
  }

  public async send(message: string): Promise<Outcome> {
    return this.#live.send(message);
  }

  public async runFlow(order: FlowOrder): Promise<Outcome> {
    return this.#live.runFlow(order);
  }

  public async runCommand(command: string): Promise<void> {
    const session = await this.#live.use();
    await session.runCommand(command);
  }

  public async sendAway(message: string): Promise<void> {
    if (this.#screen !== undefined) {
      await this.#live.sendAway(message, this.#screen);
    }
  }

  public setMode(mode: Mode): void {
    this.#live.asking.setMode(mode);
  }

  public async stopPart(name: string): Promise<void> {
    const session = await this.#live.use();
    await session.stopPart(name);
  }

  public async tellPart(name: string, message: string): Promise<boolean> {
    const session = await this.#live.use();
    return session.tellPart(name, message);
  }

  public async steer(message: string): Promise<boolean> {
    return this.#live.steer(message);
  }

  public async takeUnread(): Promise<readonly string[]> {
    return this.#live.takeUnread();
  }

  public async waitForTurn(): Promise<Outcome> {
    return this.#live.turn ?? 'done';
  }

  public async abort(): Promise<void> {
    const session = await this.#live.use();
    await session.abort();
  }

  public async suggest(): Promise<string | undefined> {
    const session = await this.#live.use();
    return session.suggest();
  }

  public async readSideNote(): Promise<void> {
    const session = await this.#live.use();
    session.readSideNote();
  }

  public async keepDecisions(ids: readonly string[]): Promise<void> {
    const session = await this.#live.use();
    session.keepDecisions(ids);
  }

  public async changeDecision(id: string, way: string): Promise<void> {
    const session = await this.#live.use();
    await session.changeDecision(id, way);
  }

  public async stopDecision(): Promise<void> {
    const session = await this.#live.use();
    session.stopDecision();
  }

  public async check(order: CheckOrder): Promise<void> {
    const session = await this.#live.use();
    await session.check(order);
  }

  public async settleFile(file: string, choice: FileChoice): Promise<void> {
    const session = await this.#live.use();
    await session.settleFile(file, choice);
  }

  public async prepareDelivery(): ReturnType<UdonSession['prepareDelivery']> {
    const session = await this.#live.use();
    return session.prepareDelivery();
  }

  public async listChanges(): ReturnType<UdonSession['listChanges']> {
    const session = await this.#live.use();
    return session.listChanges();
  }

  public async describePlace(): Promise<Place> {
    const session = await this.#live.use();
    return session.describePlace();
  }

  public async openPort(port: number): Promise<number | undefined> {
    const session = await this.#live.use();
    return session.openPort(port);
  }

  public async closePort(port: number): Promise<void> {
    const session = await this.#live.use();
    await session.closePort(port);
  }

  public async keepServers(): Promise<void> {
    const session = await this.#live.use();
    session.keepServers();
  }

  /** Gives false when this question does not wait any more. */
  public answer(questionId: string, isYes: boolean): boolean {
    return this.#live.asking.answer(questionId, isYes);
  }

  public async stop(): Promise<void> {
    await this.#live.close(true);
  }

  public async leave(): Promise<boolean> {
    return this.#screen === undefined || this.#live.leave(this.#screen);
  }

  public async close(): Promise<void> {
    await this.#live.close();
  }
}

/** The connection forgets what a call brought when the call ends, so this keeps it. */
function keep(link: RpcStub<ScreenLink>): ScreenLink {
  const screen = link.dup();
  return {
    allowCall: async (question, key) => screen.allowCall(question, key),
    allowRecipe: async (question, key) => screen.allowRecipe(question, key),
    allowRemote: async (place) => screen.allowRemote(place),
    askValue: async (name, key) => screen.askValue(name, key),
    onEvents: (events) => {
      void tell(screen.onEvents(events));
    },
    onStep: (step) => {
      void tell(screen.onStep(step));
    },
    takeBack: (key) => {
      void tell(screen.takeBack(key));
    },
  };
}

async function tell(told: PromiseLike<unknown>): Promise<void> {
  try {
    await told;
  } catch {
    // The screen went, and the end of the connection says so.
  }
}
