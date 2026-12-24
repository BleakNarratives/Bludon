import type { Sandbox } from '@udon/provider-api';

import { UDON } from './git.ts';
import type { Git } from './git.ts';
import type { Head } from './head.ts';
import { REPOSITORY, runScript } from './sandbox-script.ts';

const PACK = `${REPOSITORY}/commits`;
const SHALLOW = `${REPOSITORY}/shallow-commits`;

/** From here on, git works with the repository of the project and not with the one of Udon. */
const LEAVE = 'unset GIT_DIR GIT_WORK_TREE GIT_LITERAL_PATHSPECS';

const PACK_COMMITS = `
  ${LEAVE}
  printf '%s\\n^%s\\n' "$COMMIT" "$FLOOR" | git pack-objects --revs --thin --stdout -q > ${PACK}
`;

/**
 * The content of the files is already in the repository of Udon, so the project borrows it.
 * The commit only moves when nobody made another one in the meantime.
 */
const MOVE = `
  ${LEAVE}
  mkdir -p .git/objects/info
  echo ../udon/objects > .git/objects/info/alternates
  now="$(git rev-parse --quiet --verify HEAD) $(git symbolic-ref --quiet HEAD)"
  if [ -n "$FROM" ] && [ "$now" != "$FROM $FROM_BRANCH" ]; then echo changed; exit 0; fi
  git index-pack --stdin < ${PACK} > /dev/null || exit 1
  if [ -s ${SHALLOW} ]; then cp ${SHALLOW} .git/shallow; else rm -f .git/shallow; fi
  if [ -z "$FROM" ]; then
    git read-tree "$TO" || exit 1
  elif ! git read-tree -i -m "$FROM" "$TO"; then
    echo changed
    exit 0
  fi
  git update-ref -m 'udon: commit of the developer' "$TO_BRANCH" "$TO" || exit 1
  git symbolic-ref HEAD "$TO_BRANCH" || exit 1
  git update-index -q --refresh > /dev/null
  git config user.name "$NAME"
  git config user.email "$EMAIL"
  echo moved
`;

export interface SandboxMove {
  /** Where the sandbox must be now. Nothing in a new sandbox. */
  readonly from: Head | undefined;
  readonly to: Head;
  readonly identity: { readonly email: string; readonly name: string };
  readonly pack: Uint8Array;
  /** The commits where the history that travels ends. */
  readonly shallow: Uint8Array;
}

/** The commits in the sandbox. */
export class SandboxCommits {
  /** What the last look at the sandbox found. */
  public head: Head | undefined;
  readonly #sandbox: Sandbox;
  readonly #git: Git;

  public constructor(sandbox: Sandbox, git: Git) {
    this.#sandbox = sandbox;
    this.#git = git;
  }

  /** Brings the commits of the agent into the record. Git checks each object. */
  public async receive({ commit }: Head, floor: string): Promise<void> {
    await runScript(this.#sandbox, PACK_COMMITS, { COMMIT: commit, FLOOR: floor });
    const pack = await this.#sandbox.readFile(PACK);
    if (pack === undefined) {
      throw new Error('The sandbox lost the commits that it wanted to send.');
    }
    await this.#git(['unpack-objects', '-q', '--strict'], { input: pack });
  }

  public async move({ from, identity, pack, shallow, to }: SandboxMove): Promise<boolean> {
    await Promise.all([
      this.#sandbox.writeFile(PACK, pack),
      this.#sandbox.writeFile(SHALLOW, shallow),
    ]);
    const output = await runScript(this.#sandbox, MOVE, {
      // Without one, git on Linux makes no commit.
      EMAIL: identity.email === '' ? UDON.email : identity.email,
      FROM: from?.commit ?? '',
      FROM_BRANCH: from?.branch ?? '',
      // The history must show which commits the agent made.
      NAME: identity.name === '' ? 'Udon' : `${identity.name} (Udon)`,
      TO: to.commit,
      TO_BRANCH: to.branch,
    });
    if (output.trim() !== 'moved') {
      return false;
    }
    this.head = to;
    return true;
  }
}
