import type { Git } from './git.ts';

const NO_COMMIT = 128;

/** A row of commits in the record, one for each change. Only one Udon has the job. */
export class Line {
  readonly #git: Git;
  readonly #reference: string;
  #commit: string | undefined;
  #tree: string | undefined;

  public constructor(git: Git, reference: string) {
    this.#git = git;
    this.#reference = reference;
  }

  /** The newest tree, or undefined in a new line. */
  public get tree(): string | undefined {
    return this.#tree;
  }

  public async load(): Promise<this> {
    const { output } = await this.#git(
      ['log', '--max-count=1', '--format=%H %T', this.#reference, '--'],
      { answers: [0, NO_COMMIT] },
    );
    [this.#commit, this.#tree] = output.toString().trim().split(' ').filter(Boolean);
    return this;
  }

  public async add(tree: string, message: string): Promise<void> {
    const parents = this.#commit === undefined ? [] : ['-p', this.#commit];
    const { output } = await this.#git(['commit-tree', tree, ...parents, '-m', message]);
    const commit = output.toString().trim();
    await this.#git(['update-ref', this.#reference, commit]);
    this.#commit = commit;
    this.#tree = tree;
  }
}
