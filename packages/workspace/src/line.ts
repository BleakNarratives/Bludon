import type { Repository } from 'es-git';

import { UDON } from './git.ts';

/** A row of commits in the record, one for each change. Only one Udon has the job. */
export class Line {
  readonly #record: Repository;
  readonly #reference: string;
  #commit: string | undefined;
  #tree: string | undefined;

  public constructor(record: Repository, reference: string) {
    this.#record = record;
    this.#reference = reference;
    const commit = record.findReference(reference)?.target();
    if (typeof commit === 'string') {
      this.#commit = commit;
      this.#tree = record.getCommit(commit).treeId();
    }
  }

  /** The newest tree, or undefined in a new line. */
  public get tree(): string | undefined {
    return this.#tree;
  }

  public add(tree: string, message: string): void {
    this.#commit = this.#record.commit(this.#record.getTree(tree), message, {
      author: UDON,
      committer: UDON,
      parents: this.#commit === undefined ? [] : [this.#commit],
      updateRef: this.#reference,
    });
    this.#tree = tree;
  }
}
