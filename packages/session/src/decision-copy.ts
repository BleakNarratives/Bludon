import type { Workplace } from './workplace.ts';

/** A large project needs some time to copy. */
const TIMEOUT_SECONDS = 600;
const MARK = 'udon-copy:';
const COPY = /^udon-copy:(?<folder>\/.*\/udon-decision-\w+)$/mu;
/** The settings of the project must not run a program here. */
const GIT = 'git -c core.autocrlf=false -c core.fsmonitor=false -c core.hooksPath=/dev/null';

/** Copies the folder with everything in it, and remembers the files as they are now. */
const START = `set -e
top=$(mktemp -d "\${TMPDIR:-/tmp}/udon-decision-XXXXXX")
echo "${MARK}$top"
mkdir "$top/work"
cp -Rpc . "$top/work" 2>/dev/null || cp -a --reflink=auto . "$top/work" 2>/dev/null || cp -Rp . "$top/work"
# Such a file only points to the repository of the project, and two folders must not share that.
if [ -f "$top/work/.git" ]; then rm "$top/work/.git"; fi
git init -q --bare "$top/trees"
export GIT_DIR="$top/trees" GIT_WORK_TREE="$top/work"
cd "$top/work"
${GIT} add -A
${GIT} write-tree > "$top/before"`;

const COMPARE = `set -e
export GIT_DIR="$UDON_TOP/trees" GIT_WORK_TREE="$UDON_TOP/work"
cd "$UDON_TOP/work"
${GIT} add -A
after=$(${GIT} write-tree)
${GIT} diff --binary --full-index --no-renames --no-ext-diff --no-textconv --no-color "$(cat "$UDON_TOP/before")" "$after" > "$UDON_TOP/patch"
${GIT} diff --unified=0 --no-renames --no-ext-diff --no-textconv --no-color --no-prefix "$(cat "$UDON_TOP/before")" "$after"`;

/** All of the change arrives, or nothing of it. */
const APPLY = `GIT_DIR="$UDON_TOP/trees" GIT_WORK_TREE=. ${GIT} apply --whitespace=nowarn "$UDON_TOP/patch"`;

/** A copy of the files of a session, on the same machine. The files of the session stay as they are. */
export interface DecisionCopy extends AsyncDisposable {
  readonly folder: string;
  /** Gives what changed in the copy, as the output of `git diff`. Empty when nothing did. */
  readonly compare: () => Promise<string>;
  /** Brings the change to the files of the session. */
  readonly bring: () => Promise<void>;
}

export async function openDecisionCopy(
  place: Workplace,
  signal: AbortSignal,
): Promise<DecisionCopy> {
  const chunks: Buffer[] = [];
  const add = (chunk: Buffer): void => {
    chunks.push(chunk);
  };
  const readTop = (): string | undefined =>
    COPY.exec(Buffer.concat(chunks).toString())?.groups?.['folder'];
  try {
    await run(place, START, { onOutput: add, signal });
  } catch (error) {
    await remove(place, readTop());
    throw error;
  }
  const top = readTop();
  if (top === undefined) {
    throw new Error('Udon could not copy the files.');
  }
  const env = { UDON_TOP: top };
  return {
    bring: async () => {
      try {
        await run(place, APPLY, { env });
      } catch (error) {
        throw new Error(
          'The same lines changed in the meantime, so nothing changed. Try it again.',
          {
            cause: error,
          },
        );
      }
    },
    compare: async () => run(place, COMPARE, { env, signal }),
    folder: `${top}/work`,
    [Symbol.asyncDispose]: async () => remove(place, top),
  };
}

async function remove(place: Workplace, top: string | undefined): Promise<void> {
  if (top !== undefined) {
    await run(place, 'rm -rf "$UDON_TOP"', { env: { UDON_TOP: top } });
  }
}

interface RunOptions {
  readonly env?: Readonly<Record<string, string>>;
  readonly onOutput?: (chunk: Buffer) => void;
  readonly signal?: AbortSignal;
}

/** Gives the output, or throws when the command failed. */
async function run(
  { env: placeEnv, folder, runner }: Workplace,
  command: string,
  { env = {}, onOutput, signal }: RunOptions,
): Promise<string> {
  const chunks: Buffer[] = [];
  const exitCode = await runner.run({
    command,
    cwd: folder,
    env: { ...placeEnv, ...env },
    onOutput: (chunk) => {
      chunks.push(chunk);
      onOutput?.(chunk);
    },
    onReady: () => {
      // It is short, and a crash leaves only a folder for temporary files.
    },
    signal,
    timeoutSeconds: TIMEOUT_SECONDS,
  });
  const output = Buffer.concat(chunks).toString();
  if (exitCode !== 0) {
    throw new Error(output.trim() || `exit code ${exitCode}`);
  }
  return output;
}
