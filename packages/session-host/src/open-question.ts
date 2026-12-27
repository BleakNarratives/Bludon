import type { ScreenLink } from './protocol.ts';

/** The end of a connection can come a moment after the end of its question. */
const GRACE_MS = 1000;

export type AskLink<Said> = (link: ScreenLink, key: number) => Promise<Said>;

/** One question to all screens of the developer. The first answer counts. */
export class OpenQuestion<Said = unknown> {
  public readonly key: number;
  readonly #ask: AskLink<Said>;
  readonly #isThere: (link: ScreenLink) => boolean;
  readonly #answer = Promise.withResolvers<Said>();
  readonly #asked = new Set<ScreenLink>();

  public constructor(key: number, ask: AskLink<Said>, isThere: (link: ScreenLink) => boolean) {
    this.key = key;
    this.#ask = ask;
    this.#isThere = isThere;
  }

  /** Rejects when no screen is left that could answer. */
  public get answer(): Promise<Said> {
    return this.#answer.promise;
  }

  public ask(link: ScreenLink): void {
    this.#asked.add(link);
    void this.#wait(link);
  }

  /** Nobody can answer any more, or the question does not count any more. */
  public giveUp(): void {
    this.takeBack();
    this.#answer.reject(new Error('Nobody is there to answer.'));
  }

  public takeBack(): void {
    for (const link of this.#asked) {
      link.takeBack(this.key);
    }
    this.#asked.clear();
  }

  async #wait(link: ScreenLink): Promise<void> {
    try {
      const said = await this.#ask(link, this.key);
      if (this.#asked.delete(link)) {
        this.#answer.resolve(said);
        // The others do not have to answer any more.
        this.takeBack();
      }
    } catch (error) {
      await Bun.sleep(GRACE_MS);
      this.#asked.delete(link);
      // A screen that lost its connection can come back. One that is still there could not ask.
      if (this.#isThere(link) && this.#asked.size === 0) {
        this.#answer.reject(error);
      }
    }
  }
}
