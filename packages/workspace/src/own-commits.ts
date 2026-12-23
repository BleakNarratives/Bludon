import { readLine } from './git.ts';
import type { Git } from './git.ts';
import { parseHead } from './head.ts';
import type { Head } from './head.ts';
import { MISSING } from './trees.ts';

const FAILED = 128;

/** The commits in the folder of the developer. */
export class OwnCommits {
  readonly #own: Git;
  readonly #record: string;

  public constructor(own: Git, record: string) {
    this.#own = own;
    this.#record = record;
  }

  public async read(): Promise<Head | undefined> {
    const { exitCode, output } = await this.#own(
      ['rev-parse', '--show-prefix', 'HEAD', '--symbolic-full-name', 'HEAD'],
      { answers: [0, FAILED] },
    );
    const [prefix, commit, branch] = output.toString().split('\n');
    // A folder inside a repository does not own its commits.
    return exitCode === 0 && prefix === '' ? parseHead(commit, branch) : undefined;
  }

  public async readIdentity(): Promise<{ readonly email: string; readonly name: string }> {
    const ask = async (key: string): Promise<string> =>
      readLine(this.#own(['config', '--get', key], { answers: [0, 1] }));
    return { email: await ask('user.email'), name: await ask('user.name') };
  }

  /** Brings the commits of the agent here, without a change to a branch. */
  public async receive(reference: string): Promise<void> {
    await this.#own([
      '-c',
      'fetch.fsckObjects=true',
      'fetch',
      '--quiet',
      '--no-tags',
      '--no-write-fetch-head',
      '--no-auto-maintenance',
      this.#record,
      `+${reference}:refs/udon/agent`,
    ]);
  }

  /**
   * Goes from one commit to the other. The files are already there, so only the branch and the
   * index change. What the developer staged stays staged. Gives false when that is not possible.
   */
  public async move(from: Head, to: Head): Promise<boolean> {
    const old = from.branch === to.branch ? from.commit : await this.#findStart(to);
    if (old === undefined || (await this.#isMerging())) {
      return false;
    }
    const { exitCode } = await this.#own(['read-tree', '-i', '-m', from.commit, to.commit], {
      answers: [0, FAILED],
    });
    if (exitCode !== 0) {
      return false;
    }
    await this.#own(['update-ref', '-m', 'udon: commit of the agent', to.branch, to.commit, old]);
    if (from.branch !== to.branch) {
      await this.#own(['symbolic-ref', 'HEAD', to.branch]);
    }
    return true;
  }

  /** Gives where a branch is now, or nothing when it must stay there. */
  async #findStart({ branch, commit }: Head): Promise<string | undefined> {
    const line = await readLine(
      this.#own(['for-each-ref', '--format=%(objectname) %(worktreepath)', branch]),
    );
    if (line === '') {
      return MISSING;
    }
    const [start = '', ...worktree] = line.split(' ');
    const { exitCode } = await this.#own(['merge-base', '--is-ancestor', start, commit], {
      answers: [0, 1],
    });
    return exitCode === 0 && worktree.join('') === '' ? start : undefined;
  }

  async #isMerging(): Promise<boolean> {
    const { exitCode } = await this.#own(['rev-parse', '--quiet', '--verify', 'MERGE_HEAD'], {
      answers: [0, 1],
    });
    return exitCode === 0;
  }
}
