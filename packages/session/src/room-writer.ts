import type { AgentSession } from '@earendil-works/pi-coding-agent';
import type { RoomPart, UdonEvent, Usage } from '@udon/events';
import type { LimitFunction } from 'p-limit';

import { openWriter } from './open-writer.ts';
import type { WriterOptions } from './open-writer.ts';
import { closePi } from './pi.ts';
import { RoomTeller } from './room-teller.ts';
import { readQuestion, writeWord } from './room-text.ts';
import { runTurn } from './run-turn.ts';
import type { TurnResult } from './run-turn.ts';
import { readText, toUsage } from './translate.ts';

export interface WriterEvents {
  /** Something about the part is new. */
  readonly onChange: () => void;
  readonly onEvent: (event: UdonEvent) => void;
}

/** One agent that writes one part. It keeps what it knows until the room closes. */
export class RoomWriter {
  readonly #options: WriterOptions;
  readonly #events: WriterEvents;
  readonly #limit: LimitFunction;
  readonly #teller: RoomTeller;
  readonly #orders: string[] = [];
  #part: RoomPart;
  #pi: AgentSession | undefined;
  #work: Promise<void> | undefined;
  #isStopped = false;
  #report = '';

  public constructor(
    options: WriterOptions,
    { files, name }: Pick<RoomPart, 'files' | 'name'>,
    { limit, ...events }: WriterEvents & { readonly limit: LimitFunction },
  ) {
    this.#options = options;
    this.#events = events;
    this.#limit = limit;
    this.#teller = new RoomTeller(name, options.place.folder, events.onEvent);
    this.#part = {
      endedAt: null,
      files,
      name,
      outputTokens: 0,
      problem: '',
      startedAt: null,
      state: 'next',
    };
  }

  public get part(): RoomPart {
    return this.#part;
  }

  /** What it said at its end. */
  public get report(): string {
    return this.#report;
  }

  public get isBusy(): boolean {
    return this.#part.state === 'next' || this.#part.state === 'works';
  }

  public get usage(): Usage | undefined {
    return this.#pi && toUsage(this.#pi.getSessionStats());
  }

  /** Gives it work. It starts as soon as there is a place, or after what it does now. */
  public tell(text: string, shown: string): void {
    this.#teller.addOrder(shown, 'lead');
    this.#give(text);
  }

  /** The developer says something. An agent that works reads it after its next step. */
  public say(message: string): void {
    const text = writeWord(message);
    if (this.#pi?.isStreaming === true && !this.#isStopped) {
      this.#teller.expect(message);
      this.#pi.agent.steer({ content: text, role: 'user', timestamp: Date.now() });
      return;
    }
    this.#teller.addOrder(message, 'developer');
    this.#give(text);
  }

  public async stop(): Promise<void> {
    this.#isStopped = true;
    this.#orders.length = 0;
    if (this.#part.state === 'next') {
      this.#change({ endedAt: Date.now(), state: 'stopped' });
    }
    await this.#pi?.abort();
  }

  public async close(): Promise<void> {
    await this.stop();
    await this.#work;
    this.#teller.close();
    if (this.#pi !== undefined) {
      await closePi(this.#pi);
    }
  }

  #give(text: string): void {
    this.#orders.push(text);
    // Also after a stop that has not ended yet.
    this.#isStopped = false;
    if (!this.isBusy) {
      this.#change({ endedAt: null, problem: '', state: 'next' });
    }
    this.#work ??= this.#limit(async () => this.#run());
  }

  async #run(): Promise<void> {
    let result: TurnResult = { outcome: 'aborted' };
    try {
      while (this.#orders.length > 0) {
        this.#change({ startedAt: this.#part.startedAt ?? Date.now(), state: 'works' });
        this.#pi ??= await this.#open();
        // The developer can stop it while it opens, and then no order is left.
        const text = this.#orders.splice(0).join('\n\n');
        result = text === '' ? { outcome: 'aborted' } : await runTurn(this.#pi, text);
      }
    } catch (error) {
      result = {
        outcome: 'failed',
        reason: error instanceof Error ? error.message : String(error),
      };
    }
    this.#work = undefined;
    this.#teller.flush();
    this.#settle(result);
  }

  #settle({ outcome, reason = '' }: TurnResult): void {
    const endedAt = Date.now();
    if (this.#isStopped || outcome === 'aborted') {
      this.#change({ endedAt, state: 'stopped' });
      return;
    }
    if (outcome === 'failed') {
      this.#report = `It failed: ${reason}`;
      this.#change({ endedAt, problem: reason, state: 'failed' });
      return;
    }
    const last = this.#pi?.messages.findLast(({ role }) => role === 'assistant');
    this.#report = last === undefined ? '' : readText(last);
    const question = readQuestion(this.#report);
    this.#change(
      question === undefined
        ? { endedAt, state: 'done' }
        : { endedAt, problem: question, state: 'asks' },
    );
  }

  async #open(): Promise<AgentSession> {
    const pi = await openWriter(this.#options, this.#part.files);
    this.#teller.follow(pi);
    pi.subscribe((event) => {
      if (event.type === 'message_end' && event.message.role === 'assistant') {
        this.#change({ outputTokens: pi.getSessionStats().tokens.output });
      }
    });
    return pi;
  }

  #change(news: Partial<RoomPart>): void {
    this.#part = { ...this.#part, ...news };
    this.#events.onChange();
  }
}
