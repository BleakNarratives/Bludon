import type { Outcome, UdonEvent } from '@udon/events';
import type { JobRecord } from '@udon/workspace';

import { readSpent } from './ask-model.ts';
import { Flow } from './flow.ts';
import type { Helpers } from './helpers.ts';
import type { OpenedAgent } from './open-agent.ts';
import type { UdonSession } from './options.ts';
import { readOrder } from './orders.ts';
import { Room } from './room.ts';
import type { TurnResult } from './run-turn.ts';

const GO_ON = 'Udon was stopped and started again. Go on with the work from where you were.';

export interface LiveWorkOptions extends OpenedAgent {
  readonly helpers: Helpers;
  readonly id: string;
  /** What the agent must know before its next message. Empty when there is nothing. */
  readonly notice: string;
  readonly onEvent: (event: UdonEvent) => void;
  /** The developer sent a message or an order, so the record has to know the session. */
  readonly onStart: () => void;
  readonly record: JobRecord;
}

export type Calls = Pick<
  UdonSession,
  | 'abort'
  | 'isInFlow'
  | 'resume'
  | 'runFlow'
  | 'send'
  | 'steer'
  | 'stopPart'
  | 'takeUnread'
  | 'tellPart'
>;

/** The work of a session: messages of the developer, flows of jobs, and rooms of many agents. */
export class LiveWork {
  readonly #options: LiveWorkOptions;
  readonly #flow: Flow;
  readonly #room: Room;
  /** What the helpers found since the last work. */
  #news = '';
  #notice: string;
  #isWorking = false;
  /** Takes back a question about the last room. */
  #asking = new AbortController();

  public constructor(options: LiveWorkOptions) {
    const { helpers, jobs } = options;
    this.#options = options;
    this.#notice = options.notice;
    this.#flow = new Flow({
      ...options,
      allowJobs: jobs.allowJobs,
      crew: jobs.crew,
      takeUnread: helpers.calls.takeUnread,
      turn: async (said, head) => this.#turn(said, head),
    });
    this.#room = new Room({
      ...options,
      allowRoom: jobs.allowRoom,
      findModel: jobs.findModel,
      takeUnread: helpers.calls.takeUnread,
      turn: async (said, head) => this.#turn(said, head),
    });
  }

  public get history(): readonly UdonEvent[] {
    return this.#flow.history;
  }

  /** What a screen can do with it. */
  public get calls(): Calls {
    const flow = this.#flow;
    const room = this.#room;
    const { helpers, jobs, pi } = this.#options;
    return {
      abort: async () => {
        pi.abortBash();
        flow.stop();
        await Promise.all([room.stop(), jobs.crew.abort()]);
      },
      isInFlow: () => flow.isRunning,
      resume: async () =>
        this.#work(async () => (flow.isBroken ? flow.goOn({ kind: 'go-on' }) : flow.say(GO_ON))),
      runFlow: async (order) => {
        if (this.#isWorking) {
          throw new Error('The agent works now. Stop it with esc, or wait for its end.');
        }
        if (order.kind === 'end') {
          flow.end();
          return 'done';
        }
        return this.#work(async () => flow.goOn(order));
      },
      send: async (message) => this.#work(async () => this.#send(message)),
      steer: (message) => this.#steer(message),
      stopPart: async (name) => room.stop(name),
      takeUnread: () => [...flow.takeHeld(), ...room.takeHeld(), ...helpers.calls.takeUnread()],
      tellPart: (name, message) => room.tell(name, message),
    };
  }

  public async close(): Promise<void> {
    this.#options.pi.abortBash();
    this.#asking.abort();
    // Else the lead would go on when its writers end.
    await this.#room.stop();
    await this.#room.close();
  }

  async #send(message: string): Promise<TurnResult> {
    const order = readOrder(message);
    if (order?.kind === 'room') {
      await this.#flow.leave();
      return this.#room.start(order.request);
    }
    if (order?.kind === 'setup') {
      await this.#flow.leave();
      return this.#room.setUp(await this.#options.jobs.file.read());
    }
    if (order?.kind === 'flow') {
      await this.#room.close();
      return this.#flow.start(order.request);
    }
    return this.#room.isOpen ? this.#room.say(message) : this.#flow.say(message);
  }

  async #work(run: () => Promise<TurnResult>): Promise<Outcome> {
    const { helpers, jobs, onEvent, onStart, pi, readers } = this.#options;
    onStart();
    this.#asking.abort();
    this.#asking = new AbortController();
    this.#news = helpers.startTurn();
    this.#isWorking = true;
    const { outcome, reason } = await runSafely(run);
    this.#isWorking = false;
    const usage = readSpent(pi, [...this.#room.usage, ...readers.usage]);
    onEvent({ outcome, reason, type: 'turn_ended', usage });
    helpers.endTurn(outcome);
    const useful = this.#room.takeUseful();
    if (useful !== undefined) {
      // The work is ready, so nobody waits for this answer.
      void jobs.offerCheck(useful, this.#asking.signal);
    }
    return outcome;
  }

  async #turn(said: string | undefined, head: string): Promise<TurnResult> {
    const { desk, jobs } = this.#options;
    const notes = this.#notice + desk.startTurn() + this.#news;
    this.#notice = '';
    this.#news = '';
    const result = await jobs.crew.run(said, notes + head);
    desk.endTurn();
    return result;
  }

  #steer(message: string): boolean {
    const { helpers, jobs, pi } = this.#options;
    if (readOrder(message) !== undefined) {
      // It is no message for the agent that works now. It comes next.
      return false;
    }
    if (!this.#isWorking || !pi.isStreaming) {
      jobs.crew.hurry();
      return this.#isWorking && (this.#flow.hold(message) || this.#room.hold(message));
    }
    this.#flow.note(message);
    jobs.crew.expect(message);
    helpers.deliver(message);
    return true;
  }
}

async function runSafely(run: () => Promise<TurnResult>): Promise<TurnResult> {
  try {
    return await run();
  } catch (error) {
    return { outcome: 'failed', reason: error instanceof Error ? error.message : String(error) };
  }
}
