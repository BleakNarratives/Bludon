import { collapseProgress } from './output.ts';

/** A person reads no faster, and a command can print millions of lines. */
const PAUSE_MS = 100;
const TAIL_LINES = 10;
/** Enough for the lines, also when they are long. */
const TAIL_CHARS = 4000;

/** Tells the last lines of an output while it grows, and not each piece of it. */
export class LiveTail {
  readonly #decoder = new TextDecoder();
  readonly #onTail: (tail: string) => void;
  #text = '';
  #timer: NodeJS.Timeout | undefined;

  public constructor(onTail: (tail: string) => void) {
    this.#onTail = onTail;
  }

  public add(chunk: Uint8Array): void {
    this.#text = (this.#text + this.#decoder.decode(chunk, { stream: true })).slice(-TAIL_CHARS);
    this.#timer ??= setTimeout(() => {
      this.#timer = undefined;
      this.#tell();
    }, PAUSE_MS);
  }

  /** The command ended, and its whole output comes now. */
  public stop(): void {
    clearTimeout(this.#timer);
  }

  #tell(): void {
    // A progress bar can end with the sign that goes back to the start of its line.
    const text = collapseProgress(this.#text.trimEnd());
    if (text !== '') {
      this.#onTail(text.split('\n').slice(-TAIL_LINES).join('\n'));
    }
  }
}
