import { isFromGuest, WorkLeftError } from '@udon/events';
import type { Mode, Outcome } from '@udon/events';
import type { CheckOrder, FileChoice, FlowOrder, Place, UdonSession } from '@udon/session';
import { RpcTarget } from 'capnweb';
import type { RpcStub } from 'capnweb';

import type { Seat, Watcher } from './audience.ts';
import type { LiveSession } from './live.ts';
import type {
  Closing,
  Mark,
  OpenedSession,
  RemoteSeat,
  ScreenLink,
  SessionStatus,
  WantedSession,
  WatchLink,
  WorkLeft,
} from './protocol.ts';

/** What one connection can do with the session. A screen can only call what stands here. */
export class Door extends RpcTarget {
  readonly #live: LiveSession;
  #place: { readonly screen: ScreenLink; readonly seat: Seat } | undefined;
  #watcher: Watcher | undefined;

  public constructor(live: LiveSession) {
    super();
    this.#live = live;
  }

  public async open(
    wanted: WantedSession,
    link: RpcStub<ScreenLink>,
    remote?: RemoteSeat,
  ): Promise<Closing | OpenedSession | WorkLeft> {
    const screen = keep(link);
    const seat = { id: remote?.id ?? crypto.randomUUID(), isRemote: remote !== undefined };
    // The terminal can close while the session opens.
    this.#place = { screen, seat };
    try {
      return await this.#live.open(wanted, screen, { seat, seen: remote?.seen });
    } catch (error) {
      if (error instanceof WorkLeftError) {
        return { workLeft: error.files };
      }
      throw error;
    }
  }

  /** Shows the work to a guest. The program of the connection says who that is, and never the guest. */
  public async watch(
    guest: Omit<Watcher, 'link'>,
    link: RpcStub<WatchLink>,
    seen?: Mark,
  ): Promise<OpenedSession> {
    const kept = link.dup();
    this.#watcher = {
      ...guest,
      link: {
        onEvents: (events, mark) => {
          void tell(kept.onEvents(events, mark));
        },
      },
    };
    return this.#live.watch(this.#watcher, seen);
  }

  /** The message has the signature of the guest already. */
  public async sendAsGuest(message: string, callId?: string): Promise<void> {
    if (!isFromGuest(message)) {
      throw new Error('A guest signs each message.');
    }
    await this.#live.once.told.run(callId, async () => this.#live.sendAsGuest(message));
  }

  public readStatus(): SessionStatus {
    return this.#live.status;
  }

  /** A call with a `callId` that arrives twice happens once. */
  public async send(message: string, callId?: string): Promise<Outcome> {
    return this.#live.once.outcome.run(callId, async () =>
      this.#live.work.send(message, this.#place?.seat.id),
    );
  }

  public async runFlow(order: FlowOrder, callId?: string): Promise<Outcome> {
    return this.#live.once.outcome.run(callId, async () => this.#live.work.runFlow(order));
  }

  public async runCommand(command: string, callId?: string): Promise<void> {
    const session = await this.#live.work.use();
    await this.#live.once.told.run(callId, async () => session.runCommand(command));
  }

  public async sendAway(message: string, callId?: string): Promise<void> {
    const place = this.#place;
    if (place !== undefined) {
      await this.#live.once.told.run(callId, async () =>
        this.#live.sendAway(message, place.seat, place.screen),
      );
    }
  }

  public setMode(mode: Mode): void {
    this.#live.setMode(mode);
  }

  public async stopPart(name: string): Promise<void> {
    const session = await this.#live.work.use();
    await session.stopPart(name);
  }

  public async tellPart(name: string, message: string, callId?: string): Promise<boolean> {
    const session = await this.#live.work.use();
    return this.#live.once.isTaken.run(callId, () => session.tellPart(name, message));
  }

  public async steer(message: string, callId?: string): Promise<boolean> {
    return this.#live.once.isTaken.run(callId, async () => this.#live.work.steer(message));
  }

  public async takeUnread(callId?: string): Promise<readonly string[]> {
    return this.#live.once.unread.run(callId, async () => this.#live.work.takeUnread());
  }

  public async waitForTurn(): Promise<Outcome> {
    return this.#live.work.turn ?? 'done';
  }

  public async abort(): Promise<void> {
    const session = await this.#live.work.use();
    await session.abort();
  }

  public async suggest(): Promise<string | undefined> {
    const session = await this.#live.work.use();
    return session.suggest();
  }

  public async readSideNote(): Promise<void> {
    const session = await this.#live.work.use();
    session.readSideNote();
  }

  public async keepDecisions(ids: readonly string[]): Promise<void> {
    const session = await this.#live.work.use();
    session.keepDecisions(ids);
  }

  public async changeDecision(id: string, way: string, callId?: string): Promise<void> {
    const session = await this.#live.work.use();
    await this.#live.once.told.run(callId, async () => session.changeDecision(id, way));
  }

  public async stopDecision(): Promise<void> {
    const session = await this.#live.work.use();
    session.stopDecision();
  }

  public async check(order: CheckOrder): Promise<void> {
    const session = await this.#live.work.use();
    await session.check(order);
  }

  public async settleFiles(names: readonly string[], choice: FileChoice): Promise<void> {
    const session = await this.#live.work.use();
    await session.settleFiles(names, choice);
  }

  public async prepareDelivery(): ReturnType<UdonSession['prepareDelivery']> {
    const session = await this.#live.work.use();
    return session.prepareDelivery();
  }

  public async listChanges(): ReturnType<UdonSession['listChanges']> {
    const session = await this.#live.work.use();
    return session.listChanges();
  }

  public async describePlace(): Promise<Place> {
    const session = await this.#live.work.use();
    return session.describePlace();
  }

  public async openPort(port: number): Promise<number | undefined> {
    const session = await this.#live.work.use();
    return session.openPort(port);
  }

  public async closePort(port: number): Promise<void> {
    const session = await this.#live.work.use();
    await session.closePort(port);
  }

  public async changeModel(model: string, callId?: string): Promise<void> {
    await this.#live.once.told.run(callId, async () => this.#live.work.changeModel(model));
  }

  /** Gives false when this question does not wait any more. */
  public answer(questionId: string, isYes: boolean): boolean {
    return this.#live.asking.answer(questionId, isYes);
  }

  public async stop(): Promise<void> {
    await this.#live.close(true);
  }

  /** The developer goes, and says so. */
  public async leave(): Promise<boolean> {
    const place = this.#place;
    return place === undefined || this.#live.leave(place.seat, place.screen);
  }

  /** The connection broke. */
  public lose(): void {
    if (this.#watcher !== undefined) {
      this.#live.unwatch(this.#watcher);
    }
    if (this.#place !== undefined) {
      this.#live.lose(this.#place.seat, this.#place.screen);
    }
  }

  /** The session goes on while another screen of the developer is there. */
  public async close(): Promise<void> {
    if (this.#place !== undefined && this.#live.hasOthers(this.#place.seat)) {
      await this.leave();
      return;
    }
    await this.#live.close();
  }
}

/** The connection forgets what a call brought when the call ends, so this keeps it. */
function keep(link: RpcStub<ScreenLink>): ScreenLink {
  const screen = link.dup();
  return {
    allowCall: async (question, key) => screen.allowCall(question, key),
    allowRecipe: async (question, key) => screen.allowRecipe(question, key),
    allowRemote: async (place, key) => screen.allowRemote(place, key),
    askValue: async (name, key) => screen.askValue(name, key),
    onEvents: (events, mark) => {
      void tell(screen.onEvents(events, mark));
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
