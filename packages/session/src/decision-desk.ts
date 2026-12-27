import type { AgentSession } from '@earendil-works/pi-coding-agent';
import type { UdonEvent } from '@udon/events';

import { changeInCopy } from './decision-agent.ts';
import type { AgentOptions } from './decision-agent.ts';
import type { Decisions, NewDecision } from './decisions.ts';
import type { Memories } from './memories.ts';
import type { UdonSession } from './options.ts';
import { findUnsaid } from './unsaid.ts';

const STOPPED = 'Stopped. Nothing changed.';

export interface DeskOptions extends AgentOptions {
  readonly memories: Memories;
}

/** Shows the decisions of a session to the developer, and carries out the answers. */
export class DecisionDesk {
  readonly #pi: AgentSession;
  readonly #decisions: Decisions;
  readonly #options: DeskOptions;
  readonly #closing = new AbortController();
  #changing = new AbortController();
  /** One change at a time, because the next one starts with the files of the last one. */
  #last: Promise<void> = Promise.resolve();
  #isWorking = false;
  /** The first message of the turn. */
  #start = 0;

  public constructor(pi: AgentSession, decisions: Decisions, options: DeskOptions) {
    this.#pi = pi;
    this.#decisions = decisions;
    this.#options = options;
  }

  public get history(): readonly UdonEvent[] {
    return this.#decisions.history;
  }

  /** What a screen can do with a decision. */
  public get calls(): Pick<UdonSession, 'changeDecision' | 'keepDecisions' | 'stopDecision'> {
    return {
      changeDecision: async (id, way) => this.#queue(id, way),
      keepDecisions: (ids) => {
        this.#decisions.keep(ids);
      },
      stopDecision: () => {
        this.#changing.abort();
      },
    };
  }

  /** The agent named a decision in its answer, and not with its tool. It shows after the turn. */
  public note(decision: NewDecision): void {
    this.#decisions.addOnce(decision);
  }

  /** Gives what the agent must hear before its next message. */
  public startTurn(): string {
    this.#isWorking = true;
    this.#start = this.#pi.messages.length;
    return this.#decisions.startTurn();
  }

  /** Shows the decisions of the turn, and looks for those that the agent did not name. */
  public endTurn(): void {
    this.#isWorking = false;
    this.#decisions.show();
    if (this.#decisions.hasChanges) {
      void this.#look();
    }
  }

  /** Stops what still runs, and waits for its end. */
  public async close(): Promise<void> {
    this.#closing.abort();
    await this.#last;
    await this.#options.memories.close();
  }

  async #queue(id: string, way: string): Promise<void> {
    if (this.#isWorking) {
      throw new Error('The agent works now. Change the decision when the turn has ended.');
    }
    this.#decisions.startChange(id);
    if (this.#changing.signal.aborted) {
      this.#changing = new AbortController();
    }
    const signal = AbortSignal.any([this.#closing.signal, this.#changing.signal]);
    this.#last = this.#changeAfter(this.#last, { id, signal, way });
    await this.#last;
  }

  async #changeAfter(
    last: Promise<void>,
    {
      id,
      signal,
      way,
    }: { readonly id: string; readonly signal: AbortSignal; readonly way: string },
  ): Promise<void> {
    await last;
    const decision = this.#decisions.find(id);
    if (decision === undefined) {
      return;
    }
    try {
      if (decision.memory !== undefined) {
        const chosen = await this.#options.memories.choose(decision, way);
        this.#decisions.finishMemory(id, way, chosen);
        return;
      }
      const changed = await changeInCopy(this.#options, {
        decision,
        messages: this.#pi.messages,
        onStep: (step) => {
          this.#decisions.noteStep(id, step);
        },
        others: this.#decisions.others(id),
        signal,
        way,
      });
      this.#decisions.finishChange(id, way, changed);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.#decisions.endChange(id, signal.aborted ? STOPPED : reason);
    }
  }

  async #look(): Promise<void> {
    const { signal } = this.#closing;
    const found = await findUnsaid(this.#pi, {
      known: this.#decisions.titles,
      messages: this.#pi.messages.slice(this.#start),
      signal,
    });
    if (signal.aborted) {
      return;
    }
    for (const decision of found) {
      this.#decisions.add(decision);
    }
    // In the middle of the next turn, they wait for its end.
    if (!this.#isWorking) {
      this.#decisions.show();
    }
  }
}
