import type { CliRenderer, ProgramStatus } from '@opentui/core';

/** A state that ends so soon needs nobody, for example before the next message in the row. */
const SETTLED_MS = 1000;
const BELL = '\u0007';
const TEXTS: Readonly<Record<string, string>> = {
  blocked: 'Udon waits for you',
  done: 'Udon is done',
  error: 'Udon stopped with a problem',
};

/** Calls the developer back who looks somewhere else, when the work ends or needs them. */
export class Notices {
  readonly #renderer: CliRenderer;
  /** Until the terminal says something else, the developer is here: they have just opened Udon. */
  #isAway = false;
  #state = '';
  #since = 0;
  #isSettled = true;

  public constructor(renderer: CliRenderer) {
    this.#renderer = renderer;
    renderer.on('blur', () => {
      this.#isAway = true;
    });
    renderer.on('focus', () => {
      this.#isAway = false;
    });
  }

  /** `name` is the session. Nothing from the answer is in a notice, because others can see it. */
  public tick({ state }: ProgramStatus, name: string): void {
    const now = performance.now();
    if (state !== this.#state) {
      this.#state = state;
      this.#since = now;
      this.#isSettled = false;
    }
    if (this.#isSettled || now - this.#since < SETTLED_MS) {
      return;
    }
    // Who was here at this moment knows it, also when they go away later.
    this.#isSettled = true;
    const text = TEXTS[state];
    if (this.#isAway && text !== undefined && !this.#renderer.triggerNotification(name, text)) {
      process.stdout.write(BELL);
    }
  }
}
