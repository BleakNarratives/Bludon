import type { Outcome, UdonEvent } from '@udon/events';
import type { JobRecord } from '@udon/workspace';

import { readFlowRequest } from './flow-text.ts';
import { Flow } from './flow.ts';
import type { Helpers } from './helpers.ts';
import type { OpenedAgent } from './open-agent.ts';
import type { UdonSession } from './options.ts';
import type { TurnResult } from './run-turn.ts';
import { toUsage } from './translate.ts';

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
  'abort' | 'isInFlow' | 'resume' | 'runFlow' | 'send' | 'steer' | 'takeUnread'
>;

/** The work of a session: messages of the developer, and flows of jobs. */
export class LiveWork {
  readonly #options: LiveWorkOptions;
  readonly #flow: Flow;
  /** What the helpers found since the last work. */
  #news = '';
  #notice: string;
  #isWorking = false;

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
  }

  public get history(): readonly UdonEvent[] {
    return this.#flow.history;
  }

  /** What a screen can do with it. */
  public get calls(): Calls {
    const flow = this.#flow;
    const { helpers, jobs } = this.#options;
    return {
      abort: async () => {
        flow.stop();
        await jobs.crew.abort();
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
      send: async (message) => {
        const request = readFlowRequest(message);
        return this.#work(async () =>
          request === undefined ? flow.say(message) : flow.start(request),
        );
      },
      steer: (message) => this.#steer(message),
      takeUnread: () => [...flow.takeHeld(), ...helpers.calls.takeUnread()],
    };
  }

  async #work(run: () => Promise<TurnResult>): Promise<Outcome> {
    const { helpers, onEvent, onStart, pi } = this.#options;
    onStart();
    this.#news = helpers.startTurn();
    this.#isWorking = true;
    const { outcome, reason } = await runSafely(run);
    this.#isWorking = false;
    onEvent({ outcome, reason, type: 'turn_ended', usage: toUsage(pi.getSessionStats()) });
    helpers.endTurn(outcome);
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
    if (readFlowRequest(message) !== undefined) {
      // It is no message for the agent that works now. It comes next.
      return false;
    }
    if (!this.#isWorking || !pi.isStreaming) {
      jobs.crew.hurry();
      return this.#isWorking && this.#flow.hold(message);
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
