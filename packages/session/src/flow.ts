import type { WorkJob } from '@udon/config';
import type { UdonEvent } from '@udon/events';

import type { Findings } from './findings.ts';
import { FlowAgent } from './flow-agent.ts';
import type { FlowAgentOptions } from './flow-agent.ts';
import { FlowBook } from './flow-book.ts';
import type { FlowBookOptions, KeptJob } from './flow-book.ts';
import type { GoOnOrder } from './options.ts';
import type { TurnResult } from './run-turn.ts';

export interface FlowOptions extends FlowAgentOptions, FlowBookOptions {
  readonly findings: Findings;
  /** Reads the jobs of the project, and asks the developer when they did not allow them yet. */
  readonly allowJobs: () => Promise<readonly WorkJob[]>;
  /** Takes back the messages that the agent has not read. */
  readonly takeUnread: () => readonly string[];
}

/** A check sends the work back at most twice. Then the developer decides. */
const MAX_ROUNDS = 3;

/**
 * Does one request with the jobs of the project, one after the other. Udon owns the order and the
 * approvals, not an agent.
 */
export class Flow {
  readonly #options: FlowOptions;
  readonly #agent: FlowAgent;
  readonly #book: FlowBook;
  /** Messages that came while no agent could read them. */
  readonly #held: string[] = [];
  #isRunning = false;
  #isStopped = false;

  public constructor(options: FlowOptions) {
    this.#options = options;
    this.#agent = new FlowAgent(options);
    this.#book = new FlowBook(options);
  }

  /** The last process ended while a job worked. */
  public get isBroken(): boolean {
    return this.#book.next?.state === 'stopped';
  }

  public get isRunning(): boolean {
    return this.#isRunning;
  }

  /** A job is not done yet, also when it stands still and waits for the developer. */
  public get isOpen(): boolean {
    return this.#book.next !== undefined;
  }

  public get history(): readonly UdonEvent[] {
    return this.#book.history;
  }

  /** Starts the jobs of the project. Rejects when they cannot start, and then nothing changed. */
  public async start(request: string): Promise<TurnResult> {
    const jobs = await this.#options.allowJobs();
    this.#options.route.check(jobs);
    await this.#returnToChat();
    this.#book.start(jobs, request, this.#agent.markChat());
    return this.#work();
  }

  /** The developer says yes to the job that waits, or lets the one that stopped end its work. */
  public async goOn(order: GoOnOrder): Promise<TurnResult> {
    const { next } = this.#book;
    if (next === undefined) {
      throw new Error('No flow waits for you.');
    }
    if (next.state === 'waits') {
      this.#book.setState(next.name, 'done');
      return this.#work();
    }
    return this.#work(order);
  }

  /** Somebody else does the next work. Rejects while a job waits for the developer. */
  public async leave(): Promise<void> {
    if (this.#book.next !== undefined) {
      throw new Error('A flow still waits for you. Type /flow to end it, or to let it go on.');
    }
    await this.#returnToChat();
  }

  /** The developer does not want the rest. */
  public end(): void {
    this.#book.end();
  }

  /** A message of the developer. It goes to the agent of the job for which the flow stands still. */
  public async say(message: string): Promise<TurnResult> {
    const { next } = this.#book;
    if (next === undefined) {
      await this.#returnToChat();
      return this.#options.turn(message, '');
    }
    if (this.#book.flow !== undefined && !this.#agent.knows(next, this.#book.flow)) {
      // Its agent never started, so nobody could read the message.
      return this.#work({ kind: 'go-on', said: message });
    }
    this.#book.say(next.name, 'developer', message);
    this.#agent.focus(next);
    this.#options.findings.take();
    const result = await this.#options.turn(message, '');
    this.#book.say(next.name, 'agent', this.#agent.answer);
    const problems = this.#options.findings.take();
    if (problems !== undefined) {
      this.#book.setProblems(next.name, problems);
    }
    return result;
  }

  /** Keeps a message that comes between two agents. Gives false when no flow runs. */
  public hold(message: string): boolean {
    if (this.#isRunning) {
      this.#held.push(message);
    }
    return this.#isRunning;
  }

  /** The agent gets this message while it works. */
  public note(message: string): void {
    const { next } = this.#book;
    if (next !== undefined) {
      this.#book.say(next.name, 'developer', message);
    }
  }

  public takeHeld(): readonly string[] {
    return this.#held.splice(0);
  }

  /** The developer stops the work, also between two jobs. */
  public stop(): void {
    this.#isStopped = this.#isRunning;
  }

  /** Runs jobs until one needs the developer. `goOn` is for a job that did not end. */
  async #work(goOn?: GoOnOrder): Promise<TurnResult> {
    this.#isRunning = true;
    this.#isStopped = false;
    let result: TurnResult = { outcome: 'done' };
    let rest = goOn;
    try {
      for (let job = this.#book.next; job !== undefined; job = this.#book.next) {
        if (job.state === 'waits' || result.outcome !== 'done') {
          break;
        }
        result = await this.#do(job, rest);
        rest = undefined;
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      result = { outcome: 'failed', reason };
      this.#book.setState(this.#book.next?.name ?? '', 'stopped');
    }
    this.#isRunning = false;
    return result;
  }

  async #do(job: KeptJob, goOn: GoOnOrder | undefined): Promise<TurnResult> {
    const { name, sendsBack } = job;
    const { findings } = this.#options;
    findings.take();
    this.#book.setState(name, 'now');
    let result = await this.#runAgent(name, goOn);
    let problems = findings.take();
    if (sendsBack !== null && problems === undefined && result.outcome === 'done') {
      result = this.#noteStop(await this.#agent.askVerdict());
      problems = findings.take();
    }
    if (result.outcome === 'done' && sendsBack !== null && problems === undefined) {
      const reason = `"${name}" did not say if the work is good.`;
      result = { outcome: 'failed', reason };
    }
    if (result.outcome === 'done') {
      this.#settle(job, problems ?? []);
    } else {
      this.#book.setState(name, 'stopped');
    }
    return result;
  }

  /** Lets the agent work until it has read all messages, and keeps its report. */
  async #runAgent(name: string, goOn: GoOnOrder | undefined): Promise<TurnResult> {
    let result = await this.#startAgent(name, goOn);
    for (let late = this.#takeLate(name); late !== ''; late = this.#takeLate(name)) {
      if (result.outcome !== 'done') {
        break;
      }
      result = await this.#options.turn(late, '');
    }
    this.#book.say(name, 'agent', this.#agent.answer);
    return this.#noteStop(result);
  }

  /** A stop of the developer counts also when the agent had just ended. */
  #noteStop(result: TurnResult): TurnResult {
    return this.#isStopped && result.outcome === 'done' ? { outcome: 'aborted' } : result;
  }

  /** Decides what comes after a job that ended. */
  #settle(job: KeptJob, problems: readonly string[]): void {
    const { name, needsApproval, round } = job;
    this.#book.setProblems(name, problems);
    if (problems.length > 0 && round < MAX_ROUNDS) {
      this.#book.sendBack(job);
    } else {
      this.#book.setState(name, needsApproval || problems.length > 0 ? 'waits' : 'done');
    }
  }

  async #startAgent(name: string, goOn: GoOnOrder | undefined): Promise<TurnResult> {
    const { flow, next } = this.#book;
    if (flow === undefined || next === undefined) {
      throw new Error(`The job "${name}" is not in the flow.`);
    }
    if (goOn !== undefined && this.#agent.knows(next, flow)) {
      return this.#agent.goOn(next, goOn.notice, goOn.said);
    }
    if (goOn?.said !== undefined) {
      this.#held.push(goOn.said);
    }
    return this.#agent.start(next, flow, goOn?.notice);
  }

  /** The agent gets what came too late for its last step, before its job ends. */
  #takeLate(name: string): string {
    if (this.#isStopped) {
      return '';
    }
    const held = this.takeHeld();
    for (const message of held) {
      this.#book.say(name, 'developer', message);
    }
    const late = [...held, ...this.#options.takeUnread()];
    for (const message of late) {
      this.#options.onEvent({ message, type: 'message_read' });
    }
    return late.join('\n\n');
  }

  async #returnToChat(): Promise<void> {
    const { flow } = this.#book;
    if (flow !== undefined && !flow.isBack) {
      await this.#agent.returnToChat(flow);
      this.#book.goBack();
    }
  }
}
