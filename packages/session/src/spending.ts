import type { AssistantMessage } from '@earendil-works/pi-ai';
import type { AgentSession, ExtensionFactory } from '@earendil-works/pi-coding-agent';

import { readWeek } from './limits.ts';
import type { OpenSessionOptions, RecipeDialog, SpendingLimits } from './options.ts';

/** Digits after the point. */
const CENTS = 2;
const REASON =
  'Udon did not run this, because the developer has a limit for what a session uses. The work stops here.';

interface Reached {
  /** What the developer reads. */
  readonly text: string;
  readonly next: string;
  readonly allow: () => void;
}

/** So a question beside the conversation counts too. */
const followed = new WeakMap<AgentSession, Spending>();

/**
 * Counts what all agents of one session use. At a limit, each of them waits before its next step,
 * until the developer says yes. After a no, or without a screen, the work stops.
 */
export class Spending {
  readonly #limits: SpendingLimits;
  readonly #dialog: RecipeDialog | undefined;
  #spent = 0;
  /** The next question comes here. */
  #dollarsUntil: number;
  #weekPercent = 0;
  #isWeekAllowed = false;
  #question: Promise<boolean> | undefined;
  #stopped = '';
  #ending = new AbortController();
  #onStop: (() => void) | undefined;

  public constructor({
    onRecipe,
    spending = 'none',
  }: Pick<OpenSessionOptions, 'onRecipe' | 'spending'>) {
    this.#limits = spending === 'none' ? {} : spending;
    this.#dialog = onRecipe;
    this.#dollarsUntil = this.#limits.dollars ?? Infinity;
  }

  /** Why the work stopped. Empty when it did not. */
  public get stopReason(): string {
    return this.#stopped;
  }

  /** Stands between each agent of the session and its next step. */
  public readonly guard: ExtensionFactory = (pi) => {
    pi.on('after_provider_response', ({ headers }) => {
      this.#weekPercent = readWeek(headers) ?? this.#weekPercent;
    });
    pi.on('tool_call', async () => ((await this.mayGoOn()) ? {} : { block: true, reason: REASON }));
  };

  /** Stops all agents of the session. It must not wait for them, because they wait for the answer. */
  public tellStop(listener: () => void): void {
    this.#onStop = listener;
  }

  /** Counts an agent from now on, and what it used in an earlier start of Udon. */
  public follow(session: AgentSession): void {
    followed.set(session, this);
    for (const message of session.messages) {
      if (message.role === 'assistant') {
        this.count(session, message);
      }
    }
    session.subscribe((event) => {
      if (event.type === 'message_end' && event.message.role === 'assistant') {
        this.count(session, event.message);
      }
    });
  }

  /** With a subscription, Pi can name the price that a key would pay. Nobody pays that. */
  public count(
    { modelRuntime }: AgentSession,
    { provider, usage }: Pick<AssistantMessage, 'provider' | 'usage'>,
  ): void {
    if (!modelRuntime.isUsingOAuth(provider)) {
      this.#spent += usage.cost.total;
    }
  }

  /** New work starts, so the developer can answer in another way than before. */
  public start(): void {
    this.#stopped = '';
    this.#ending = new AbortController();
  }

  public end(): void {
    this.#ending.abort();
  }

  /** All agents wait for the same answer. */
  public async mayGoOn(): Promise<boolean> {
    if (this.#stopped !== '') {
      return false;
    }
    const reached = this.#findReached();
    if (reached === undefined) {
      return true;
    }
    this.#question ??= this.#ask(reached);
    return this.#question;
  }

  async #ask({ allow, next, text }: Reached): Promise<boolean> {
    const question = {
      isFirst: true,
      kind: 'spending',
      recipe: '',
      secrets: [],
      used: [text, next],
    } as const;
    const isAllowed =
      (await this.#dialog?.allow(question, this.#ending.signal).catch(() => false)) ?? false;
    if (isAllowed) {
      allow();
    } else {
      this.#stopped = `${text} So the work stopped. Udon asks again with your next message.`;
      this.#onStop?.();
    }
    this.#question = undefined;
    return isAllowed;
  }

  #findReached(): Reached | undefined {
    const { dollars, week } = this.#limits;
    if (dollars !== undefined && this.#spent >= this.#dollarsUntil) {
      return {
        allow: () => {
          this.#dollarsUntil = this.#spent + dollars;
        },
        next: `A yes lets it use $${dollars} more, and then Udon asks again.`,
        text: `This session used $${this.#spent.toFixed(CENTS)}, and your limit is $${dollars}.`,
      };
    }
    if (week !== undefined && this.#weekPercent >= week && !this.#isWeekAllowed) {
      return {
        allow: () => {
          this.#isWeekAllowed = true;
        },
        next: 'After a yes, Udon does not ask about the week again in this session.',
        text: `${this.#weekPercent} % of the week of your subscription is used, and your limit is ${week} %.`,
      };
    }
    return undefined;
  }
}

/** The answer to a question beside the conversation. */
export function countBeside(
  pi: AgentSession,
  answer: Pick<AssistantMessage, 'provider' | 'usage'>,
): void {
  followed.get(pi)?.count(pi, answer);
}
