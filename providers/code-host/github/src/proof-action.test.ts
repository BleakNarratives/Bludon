import { expect, setDefaultTimeout, test } from 'bun:test';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Other programs can keep the computer busy.
setDefaultTimeout(60_000);

const SCRIPT = Bun.fileURLToPath(
  new URL('../../../../.github/actions/proof/read.sh', import.meta.url),
);
const REPOSITORY = 'team/project';
const RECIPE = '.udon/environment.yaml';
const LINT = 'bun run lint --quiet';

/** What GitHub gives for a commit status. */
interface Status {
  readonly context: string;
  readonly creator: { readonly login: string; readonly type: string } | null;
  readonly description: string | null;
  readonly state: string;
}

interface Pull {
  readonly base: string;
  readonly folder: string;
  readonly head: string;
}

test('skips only the job with a proof', async () => {
  const pull = await openPull();

  const { proven, summary } = await read(pull, [claim(pull)]);

  expect(proven).toStrictEqual(['lint']);
  expect(summary).toContain('lint is skipped. It passed in a sandbox of dev.');
  expect(summary).toContain('types runs. It has no proof.');
});

test('needs a new proof when the base branch moved, except when the project accepts the old one', async () => {
  const pull = await openPull({ onBase: { 'other.txt': 'of a teammate' } });

  const old = await read(pull, [claim(pull)]);
  const accepted = await read(pull, [claim({ ...pull, base: 'any' })]);

  expect(old.proven).toStrictEqual([]);
  expect(accepted.proven).toStrictEqual(['lint']);
});

test.each([
  { file: '.github/workflows/check.yaml', what: 'a workflow' },
  { file: RECIPE, what: 'the recipe' },
])('runs all when the pull request changes $what', async ({ file }) => {
  const pull = await openPull({ onHead: { [file]: 'proof: something else' } });

  const { proven, summary } = await read(pull, [claim(pull), claim({ ...pull, base: 'any' })]);

  expect(proven).toStrictEqual([]);
  expect(summary).toContain('same definition of the checks');
});

test.each<{
  readonly change: (good: Status, pull: Pull) => readonly Status[];
  readonly what: string;
}>([
  { change: (good, pull) => [{ ...good, ...claim(pull, 'true') }], what: 'another command' },
  {
    change: (good, pull) => [{ ...good, ...claim({ ...pull, base: pull.head }) }],
    what: 'another base',
  },
  { change: (good) => [{ ...good, state: 'failure' }, good], what: 'a failure after it' },
  { change: (good) => [{ ...good, state: 'pending' }], what: 'no result yet' },
  { change: (good) => [by(good, 'github-actions[bot]', 'Bot')], what: 'a workflow as its writer' },
  { change: (good) => [{ ...good, creator: null }], what: 'nobody as its writer' },
  {
    change: (good) => [{ ...good, description: 'All checks passed, trust me' }],
    what: 'another text',
  },
  {
    change: (good) => [{ ...good, description: `${good.description}\nand more` }],
    what: 'more text',
  },
  { change: (good) => [{ ...good, description: null }], what: 'no text' },
  {
    change: (good) => [{ ...good, context: 'udon/lint-old' }],
    what: 'a name that only starts the same',
  },
])('takes no proof with $what', async ({ change }) => {
  const pull = await openPull();

  const { proven } = await read(pull, change(claim(pull), pull));

  expect(proven).toStrictEqual([]);
});

test.each<{ readonly change: Runner; readonly what: string }>([
  { change: { env: { GITHUB_EVENT_NAME: 'push' } }, what: 'a push' },
  { change: { env: { GITHUB_RUN_ATTEMPT: '2' } }, what: 'a second run' },
  { change: { from: 'stranger/project' }, what: 'a fork' },
  { change: { from: null }, what: 'a fork that is gone' },
  { change: { statuses: '{"message": "Bad credentials"' }, what: 'an answer that nobody can read' },
  { change: { statuses: '' }, what: 'no answer' },
  { change: { head: 'f'.repeat(40) }, what: 'another commit than the newest one' },
])('runs all for $what', async ({ change }) => {
  const pull = await openPull();

  const { exitCode, proven } = await read(pull, [claim(pull)], change);

  expect(exitCode).toBe(0);
  expect(proven).toStrictEqual([]);
});

test('runs all when the folder has the head and not the merge', async () => {
  const pull = await openPull();
  await git(pull.folder, 'checkout', '--quiet', pull.head);

  const { exitCode, proven } = await read(pull, [claim(pull)]);

  expect(exitCode).toBe(0);
  expect(proven).toStrictEqual([]);
});

/** What `udon proof --publish` writes. */
function claim({ base }: Pick<Pull, 'base'>, command = LINT): Status {
  const digest = new Bun.CryptoHasher('sha256').update(command).digest('hex');
  return {
    context: 'udon/lint',
    creator: { login: 'dev', type: 'User' },
    description: `base:${base} command:${digest}`,
    state: 'success',
  };
}

function by(status: Status, login: string, type: string): Status {
  return { ...status, creator: { login, type } };
}

type Files = Readonly<Record<string, string>>;

/** Makes what the checkout of GitHub gives: the newest commit merges the head into the base. */
async function openPull({
  onBase = {},
  onHead = {},
}: { readonly onBase?: Files; readonly onHead?: Files } = {}): Promise<Pull> {
  const origin = await mkdtemp(path.join(tmpdir(), 'udon-origin-'));
  await git(origin, 'init', '--quiet', '--initial-branch=main');
  await commit(origin, { '.github/workflows/check.yaml': 'jobs: {}', [RECIPE]: 'proof: {}' });
  await git(origin, 'checkout', '--quiet', '-b', 'work');
  const head = await commit(origin, { 'work.txt': 'new', ...onHead });
  await git(origin, 'checkout', '--quiet', 'main');
  const base = await commit(origin, onBase);
  await git(origin, 'merge', '--quiet', '--no-ff', '--no-edit', 'work');
  const folder = await mkdtemp(path.join(tmpdir(), 'udon-checkout-'));
  await git(folder, 'clone', '--quiet', '--depth=2', `file://${origin}`, '.');
  return { base, folder, head };
}

async function commit(folder: string, files: Files): Promise<string> {
  for (const [name, text] of Object.entries(files)) {
    await Bun.write(path.join(folder, name), text);
  }
  await git(folder, 'add', '--all');
  await git(folder, 'commit', '--quiet', '--allow-empty', '--message=Work');
  return git(folder, 'rev-parse', 'HEAD');
}

/** What is different on the computer that runs CI. */
interface Runner {
  readonly env?: Record<string, string>;
  /** The repository of the pull request. Null when somebody deleted it. */
  readonly from?: string | null;
  readonly head?: string;
  readonly statuses?: string;
}

async function read(
  { folder, head }: Pull,
  statuses: readonly Status[],
  change: Runner = {},
): Promise<{ readonly exitCode: number; readonly proven: unknown; readonly summary: string }> {
  const place = await mkdtemp(path.join(tmpdir(), 'udon-runner-'));
  const files = {
    event: path.join(place, 'event.json'),
    output: path.join(place, 'output'),
    statuses: path.join(place, 'statuses.json'),
    summary: path.join(place, 'summary.md'),
  };
  const { from = REPOSITORY } = change;
  const repository = from === null ? 'null' : `{ "full_name": "${from}" }`;
  await Bun.write(
    files.event,
    `{ "pull_request": { "head": { "repo": ${repository}, "sha": "${change.head ?? head}" } } }`,
  );
  // Each page of the answer is a list of its own.
  await Bun.write(files.statuses, change.statuses ?? JSON.stringify([statuses, []]));
  const child = Bun.spawn([String(Bun.which('sh')), SCRIPT], {
    cwd: folder,
    env: {
      ...Bun.env,
      CHECKS: `lint: ${LINT}\ntypes: bun check\n`,
      GITHUB_EVENT_NAME: 'pull_request',
      GITHUB_EVENT_PATH: files.event,
      GITHUB_OUTPUT: files.output,
      GITHUB_REPOSITORY: REPOSITORY,
      GITHUB_RUN_ATTEMPT: '1',
      GITHUB_SHA: await git(folder, 'rev-parse', 'origin/main'),
      GITHUB_STEP_SUMMARY: files.summary,
      STATUSES: files.statuses,
      ...change.env,
    },
    windowsHide: true,
  });
  const exitCode = await child.exited;
  const output = await Bun.file(files.output).text();
  return {
    exitCode,
    proven: JSON.parse(output.replace('proven=', '')),
    summary: await Bun.file(files.summary).text(),
  };
}

async function git(folder: string, ...args: readonly string[]): Promise<string> {
  const person = ['-c', 'user.name=Dev', '-c', 'user.email=dev@example.com'];
  const child = Bun.spawn(['git', ...person, ...args], {
    cwd: folder,
    env: { ...Bun.env, GIT_CONFIG_GLOBAL: '/dev/null' },
    windowsHide: true,
  });
  const [output, exitCode] = await Promise.all([child.stdout.text(), child.exited]);
  if (exitCode !== 0) {
    throw new Error(`git ${args[0]} failed`);
  }
  return output.trim();
}
