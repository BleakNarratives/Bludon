import type { Sandbox } from '@udon/provider-api';

import { gitVariables, PRIVATE_ATTRIBUTES, PRIVATE_SETTINGS } from './git.ts';
import type { Git } from './git.ts';
import type { Side, WriteResult } from './side.ts';

const TIME_LIMIT_SECONDS = 600;
/** In the `.git` of the sandbox, so that no tool takes it for a file of the project. */
const REPOSITORY = '.git/udon';
const PACK = `${REPOSITORY}/pack`;
const PLACES = `${REPOSITORY}/places`;
const ERRORS = `${REPOSITORY}/errors`;
/** Many files are faster as one pack, a few are faster as loose files. */
const LOOSE_FILES = 100;
const PACK_COUNT_OFFSET = 8;

const PREPARE = `
  (unset GIT_DIR GIT_WORK_TREE; [ -e .git/HEAD ] || git init -q)
  [ -e "$GIT_DIR/ready" ] || {
    git init -q
    printf '%s' "$SETTINGS" >> "$GIT_DIR/config"
    mkdir -p "$GIT_DIR/info"
    printf '%s' "$ATTRIBUTES" > "$GIT_DIR/info/attributes"
    git mktree < /dev/null > /dev/null
    : > "$GIT_DIR/ready"
  }
  rm -f "$GIT_DIR/index.lock"
`;

/** A file that cannot be read keeps its last known content. */
const READ = `
  git add -A --ignore-errors || [ $? = 1 ] || exit 1
  tree=$(git write-tree) || exit 1
  if [ "$tree" != "$KNOWN" ]; then
    printf '%s\\n^%s\\n' "$tree" "$KNOWN" |
      git pack-objects --revs --thin --stdout -q > ${PACK} || exit 1
  fi
  echo "$tree"
`;

/** Prints each place where something is that git does not know. */
const FIND_TAKEN = `
  for place; do
    name=\${place%/}
    if [ -L "$name" ]; then
      printf "%s\\\\0" "$place"
    elif [ -d "$name" ]; then
      [ "$name" != "$place" ] || [ -z "$(git ls-files --others -- "$place")" ] ||
        printf "%s\\\\0" "$place"
    elif [ -e "$name" ]; then
      printf "%s\\\\0" "$place"
    fi
  done
`;

const WRITE = `
  git $UNPACK < ${PACK} > /dev/null || exit 1
  xargs -0 sh -c "$FIND_TAKEN" sh < ${PLACES} > ${PLACES}.taken || exit 1
  if [ -s ${PLACES}.taken ]; then
    printf 'in-the-way\\0'
    cat ${PLACES}.taken
  elif git read-tree -m -u "$FROM" "$TO" > /dev/null; then
    printf 'written\\0'
  else
    printf 'changed\\0'
  fi
`;

/** The folder in the sandbox. Only what changed travels, as one git pack. */
export async function openSandboxFolder(sandbox: Sandbox, git: Git): Promise<Side> {
  await runScript(sandbox, PREPARE, {
    ATTRIBUTES: PRIVATE_ATTRIBUTES,
    SETTINGS: PRIVATE_SETTINGS,
  });
  return {
    name: 'sandbox',
    read: async (known) => {
      const output = await runScript(sandbox, READ, { KNOWN: known });
      const tree = readTreeId(output);
      if (tree !== known) {
        const pack = await sandbox.readFile(PACK);
        if (pack === undefined) {
          throw new Error('The sandbox lost the files that it wanted to send.');
        }
        await git(chooseUnpack(pack), { input: pack });
      }
      return tree;
    },
    write: async ({ from, newPlaces, to }) => {
      const { output: pack } = await git(['pack-objects', '--revs', '--thin', '--stdout', '-q'], {
        input: `${to}\n^${from}\n`,
      });
      await Promise.all([
        sandbox.writeFile(PACK, pack),
        sandbox.writeFile(PLACES, Buffer.from(newPlaces.map((place) => `${place}\0`).join(''))),
      ]);
      const output = await runScript(sandbox, WRITE, {
        FIND_TAKEN,
        FROM: from,
        TO: to,
        UNPACK: chooseUnpack(pack).join(' '),
      });
      return readWriteResult(output);
    },
  };
}

/** The agent controls the sandbox. Anything but an id could reach git as an option. */
function readTreeId(output: string): string {
  const tree = output.trim();
  if (!/^[0-9a-f]{40}$/u.test(tree)) {
    throw new Error('The sandbox gave an id of its files that is not valid.');
  }
  return tree;
}

function readWriteResult(output: string): WriteResult {
  const [kind, ...places] = output.split('\0').slice(0, -1);
  if (kind === 'in-the-way') {
    return { kind, places };
  }
  if (kind === 'changed' || kind === 'written') {
    return { kind };
  }
  throw new Error(`The sandbox gave an answer that Udon does not know: ${output}`);
}

function chooseUnpack(pack: Uint8Array): readonly string[] {
  const count = Buffer.from(pack).readUInt32BE(PACK_COUNT_OFFSET);
  return count > LOOSE_FILES ? ['index-pack', '--stdin', '--fix-thin'] : ['unpack-objects', '-q'];
}

/** Gives what the script prints. The errors go to a file, because a sandbox mixes both outputs. */
async function runScript(
  sandbox: Sandbox,
  script: string,
  env: Readonly<Record<string, string>>,
): Promise<string> {
  const chunks: Buffer[] = [];
  const exitCode = await sandbox.run({
    command: `mkdir -p ${REPOSITORY}\n(${script}\n) 2> ${ERRORS}`,
    cwd: sandbox.folder,
    env: { ...gitVariables(REPOSITORY, '.'), ...env },
    onOutput: (chunk) => {
      chunks.push(chunk);
    },
    onReady: () => {
      // These scripts are short and safe to repeat, so nobody has to find them again.
    },
    timeoutSeconds: TIME_LIMIT_SECONDS,
  });
  if (exitCode !== 0) {
    const reason = Buffer.from((await sandbox.readFile(ERRORS)) ?? []).toString();
    throw new Error(`The sandbox could not sync its files: ${reason.trim() || `exit ${exitCode}`}`);
  }
  return Buffer.concat(chunks).toString();
}
