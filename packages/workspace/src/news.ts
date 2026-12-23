import type { CommitSync } from './commits.ts';
import type { Question } from './questions.ts';

/** What the developer has to settle. */
export interface Waiting {
  /**
   * Both sides made commits that do not follow each other. The commits of the agent wait at
   * `refs/udon/agent` in the folder of the developer, who has to merge them.
   */
  readonly areCommitsApart: boolean;
  readonly questions: readonly Question[];
}

/** Syncs the commits after the files, and says when something else waits for the developer. */
export class News {
  readonly #commits: CommitSync;
  readonly #onError: (error: unknown) => void;
  readonly #onWaiting: ((waiting: Waiting) => void) | undefined;
  #told: Waiting = { areCommitsApart: false, questions: [] };

  public constructor(
    commits: CommitSync,
    onError: (error: unknown) => void,
    onWaiting?: (waiting: Waiting) => void,
  ) {
    this.#commits = commits;
    this.#onError = onError;
    this.#onWaiting = onWaiting;
  }

  /** `files` is the tree that the sandbox has now. */
  public async tell(files: string, questions: readonly Question[]): Promise<void> {
    try {
      await this.#commits.sync(files);
    } catch (error) {
      // The files matter more. The next sync tries the commits again.
      this.#onError(error);
    }
    const waiting = { areCommitsApart: this.#commits.isApart, questions };
    if (!Bun.deepEquals(waiting, this.#told)) {
      this.#told = waiting;
      this.#onWaiting?.(waiting);
    }
  }
}
