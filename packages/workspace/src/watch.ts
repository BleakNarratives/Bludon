import { watch } from 'node:fs';
import path from 'node:path';

const PAUSE_MS = 30;
/** The system can lose a message about a change, so this looks again from time to time. */
const LOOK_AGAIN_MS = 10_000;
/** The system says nothing about a change that comes right after the start. */
const FIRST_LOOK_MS = 300;
const SECOND_LOOK_MS = 1500;

/** Runs `onChange` soon after a file in the folder changes, and never twice at the same time. */
export class FolderWatcher implements Disposable {
  readonly #stack = new DisposableStack();
  readonly #onChange: () => Promise<void>;
  readonly #onError: (error: unknown) => void;
  #change = Promise.withResolvers<true>();

  public constructor(onChange: () => Promise<void>, onError: (error: unknown) => void) {
    this.#onChange = onChange;
    this.#onError = onError;
  }

  public start(folder: string): this {
    const watcher = watch(folder, { recursive: true }, (...[, name]) => {
      if (name?.split(path.sep)[0] !== '.git') {
        this.#change.resolve(true);
      }
    });
    watcher.on('error', this.#onError);
    const look = (): void => {
      this.#change.resolve(true);
    };
    const timers = [
      setTimeout(look, FIRST_LOOK_MS),
      setTimeout(look, SECOND_LOOK_MS),
      setInterval(look, LOOK_AGAIN_MS),
    ];
    this.#stack.defer(() => {
      watcher.close();
      for (const timer of timers) {
        clearTimeout(timer);
      }
    });
    void this.#work();
    return this;
  }

  public [Symbol.dispose](): void {
    this.#stack.dispose();
    this.#change.resolve(true);
  }

  async #work(): Promise<void> {
    while (!this.#stack.disposed) {
      await this.#change.promise;
      await Bun.sleep(PAUSE_MS);
      this.#change = Promise.withResolvers<true>();
      await this.#look();
    }
  }

  async #look(): Promise<void> {
    if (this.#stack.disposed) {
      return;
    }
    try {
      await this.#onChange();
    } catch (error) {
      this.#onError(error);
    }
  }
}
