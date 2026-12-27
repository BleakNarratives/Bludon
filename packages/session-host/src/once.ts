import type { Outcome } from '@udon/events';

const MAX_KEPT = 200;

export interface OnceCalls {
  readonly isTaken: Once<boolean>;
  readonly outcome: Once<Outcome>;
  readonly told: Once<unknown>;
  readonly unread: Once<readonly string[]>;
}

/**
 * Does each call once. A screen that lost its connection does not know if a call arrived, so it
 * asks again with the same id, and gets the answer of the first time.
 */
export class Once<Answer> {
  readonly #answers = new Map<string, Promise<Answer>>();

  public async run(id: string | undefined, work: () => Answer | Promise<Answer>): Promise<Answer> {
    if (id === undefined) {
      return work();
    }
    const known = this.#answers.get(id);
    if (known !== undefined) {
      return known;
    }
    const answer = start(work);
    this.#answers.set(id, answer);
    const [oldest] = this.#answers.keys();
    if (this.#answers.size > MAX_KEPT && oldest !== undefined) {
      this.#answers.delete(oldest);
    }
    return answer;
  }
}

/** The calls of one session, by the kind of their answer. */
export function createOnceCalls(): OnceCalls {
  return { isTaken: new Once(), outcome: new Once(), told: new Once(), unread: new Once() };
}

async function start<Answer>(work: () => Answer | Promise<Answer>): Promise<Answer> {
  return work();
}
