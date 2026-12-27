import type { Outcome, UdonEvent } from '@udon/events';
import type { JobRecord } from '@udon/workspace';

import { readSpent } from './ask-model.ts';
import { Fleet } from './fleet.ts';
import { Flow } from './flow.ts';
import type { Helpers } from './helpers.ts';
import type { OpenedAgent } from './open-agent.ts';
import type { UdonSession } from './options.ts';
import { readOrder } from './orders.ts';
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

/** The work of a session: messages of the developer, flows of jobs, and fleets of many agents. */
export class LiveWork {
  readonly #options: LiveWorkOptions;
  readonly #flow: Flow;
  readonly #fleet: Fleet;
  /** What the helpers found since the last work. */
  #news = '';
  #notice: string;
  #isWorking = false;
  /** Takes back a question about the last fleet. */
  #asking = new AbortController();

  public constructor(options: LiveWorkOptions) {
    const { helpers, jobs, spending } = options;
    spending.tellStop(() => {
      void this.calls.abort();
    });
    this.#options = options;
    this.#notice = options.notice;
    this.#flow = new Flow({
      ...options,
      allowJobs: jobs.allowJobs,
      crew: jobs.crew,
      takeUnread: helpers.calls.takeUnread,
      turn: async (said, head) => this.#turn(said, head),
    });
    this.#fleet = new Fleet({
      ...options,
      allowFleet: jobs.allowFleet,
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
    const fleet = this.#fleet;
    const { helpers, jobs, pi } = this.#options;
    return {
      abort: async () => {
        pi.abortBash();
        flow.stop();
        await Promise.all([fleet.stop(), jobs.crew.abort()]);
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
      stopPart: async (name) => fleet.stop(name),
      takeUnread: () => [...flow.takeHeld(), ...fleet.takeHeld(), ...helpers.calls.takeUnread()],
      tellPart: (name, message) => fleet.tell(name, message),
    };
  }

  public async close(): Promise<void> {
    this.#options.pi.abortBash();
    this.#asking.abort();
    // Else the lead would go on when its writers end.
    await this.#fleet.stop();
    await this.#fleet.close();
  }

  async #send(message: string): Promise<TurnResult> {
    const order = readOrder(message);
    if (order?.kind === 'fleet') {
      await this.#flow.leave();
      return this.#fleet.start({ full: order.request, said: order.request });
    }
    if (order?.kind === 'care') {
      await this.#flow.leave();
      await this.#fleet.close();
      return this.#turn(order.request, await this.#options.jobs.file.writeCareHead());
    }
    if (order?.kind === 'recipe') {
      await this.#flow.leave();
      await this.#fleet.close();
      return this.#turn(order.request, '');
    }
    if (order?.kind === 'setup') {
      await this.#flow.leave();
      return this.#fleet.setUp(await this.#options.jobs.file.read());
    }
    if (order?.kind === 'flow') {
      await this.#fleet.close();
      return this.#flow.start(order.request);
    }
    return this.#fleet.isOpen ? this.#fleet.say(message) : this.#chat(message);
  }

  /** The agent of the chat does the work, or it asks for a fleet. */
  async #chat(message: string): Promise<TurnResult> {
    const { door } = this.#options;
    // A job that waits for a yes must not end because its agent starts something else.
    if (this.#flow.isOpen) {
      return this.#flow.say(message);
    }
    door.open(message);
    const result = await this.#flow.say(message);
    const request = door.close();
    return request === undefined || result.outcome !== 'done'
      ? result
      : this.#fleet.start(request, 'lead');
  }

  async #work(run: () => Promise<TurnResult>): Promise<Outcome> {
    const { helpers, jobs, onEvent, onStart, pi, readers } = this.#options;
    onStart();
    this.#asking.abort();
    this.#asking = new AbortController();
    this.#news = helpers.startTurn();
    this.#isWorking = true;
    const { outcome, reason } = await this.#runInLimits(run);
    this.#isWorking = false;
    const usage = readSpent(pi, [...this.#fleet.usage, ...readers.usage]);
    onEvent({ outcome, reason, type: 'turn_ended', usage });
    helpers.endTurn(outcome);
    const useful = this.#fleet.takeUseful();
    if (useful !== undefined) {
      // The work is ready, so nobody waits for this answer.
      void jobs.offerCheck(useful, this.#asking.signal);
    }
    return outcome;
  }

  /** The developer hears why it stopped, also when they come back later. */
  async #runInLimits(run: () => Promise<TurnResult>): Promise<TurnResult> {
    const { spending } = this.#options;
    spending.start();
    const result: TurnResult = (await spending.mayGoOn())
      ? await runSafely(run)
      : { outcome: 'failed' };
    spending.end();
    const reason = spending.stopReason;
    return reason === '' ? result : { outcome: 'failed', reason };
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
    const { door, helpers, jobs, pi } = this.#options;
    if (readOrder(message) !== undefined) {
      // It is no message for the agent that works now. It comes next.
      return false;
    }
    if (!this.#isWorking || !pi.isStreaming) {
      jobs.crew.hurry();
      return this.#isWorking && (this.#flow.hold(message) || this.#fleet.hold(message));
    }
    this.#flow.note(message);
    jobs.crew.expect(message);
    door.hear(message);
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
