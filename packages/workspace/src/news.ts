import type { CommitSync } from './commits.ts';
import type { Question } from './questions.ts';

/** What the developer has to settle. */
export interface Waiting {
  /**
   * Both sides made commits that do not follow each other. The commits of the agent wait at
   * `refs/udon/agent` in the folder of the developer, who has to merge them.
   */
  readonly areCommitsApart: boolean;
  /** The commits of the agent hold a private file or a link out of the project. They wait there too. */
  readonly areCommitsUnsafe: boolean;
  readonly questions: readonly Question[];
}

/** Syncs the commits after the files, and says when something else waits for the developer. */
export class News {
  readonly #commits: CommitSync;
  readonly #onError: (error: unknown) => void;
  readonly #onWaiting: ((waiting: Waiting) => void) | undefined;
  #told: Waiting = { areCommitsApart: false, areCommitsUnsafe: false, questions: [] };

  public constructor(
    commits: CommitSync,
    onError: (error: unknown) => void,
    onWaiting?: (waiting: Waiting) => void,
  ) {
    this.#commits = commits;
    this.#onError = onError;
    this.#onWaiting = onWaiting;
  }

  public read(questions: readonly Question[]): Waiting {
    const { isApart, isUnsafe } = this.#commits;
    return { areCommitsApart: isApart, areCommitsUnsafe: isUnsafe, questions };
  }

  /** `files` is the tree that the sandbox has now. */
  public async tell(files: string, questions: readonly Question[]): Promise<void> {
    try {
      await this.#commits.sync(files);
    } catch (error) {
      // The files matter more. The next sync tries the commits again.
      this.#onError(error);
    }
    const waiting = this.read(questions);
    if (!Bun.deepEquals(waiting, this.#told)) {
      this.#told = waiting;
      this.#onWaiting?.(waiting);
    }
  }
}
