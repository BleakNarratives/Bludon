import { Database } from 'bun:sqlite';
import { expect, setDefaultTimeout, test } from 'bun:test';
import { mkdir, mkdtemp, readdir, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { UdonEvent } from '@udon/events';

import { createDesk, finish, waitForFile } from './desk.fixture.ts';
import type { Desk } from './desk.fixture.ts';

// Each test runs the real command, also on a busy computer.
setDefaultTimeout(120_000);

const LOCAL = ['--sandbox', 'local:folder'] as const;
/** Starts a server in the background, and waits until it runs. It ends by itself after a while. */
const SERVER = {
  args: {
    command: `'${process.execPath}' -e "Bun.serve({ fetch: () => new Response(), port: 0 }); await Bun.write('up', String(process.pid)); setTimeout(process.exit, 60000)" >/dev/null 2>&1 & until [ -s up ]; do sleep 0.1; done`,
  },
  tool: 'bash',
} as const;

test('works in the folder of the developer, and goes on there after a restart', async () => {
  const desk = await createDesk();
  await desk.file('add.ts').write('export const add = (a, b) => a - b;\n');

  const first = await desk.run(
    ['run', ...LOCAL, 'fix the sum'],
    [
      { args: { edits: [{ newText: 'a + b', oldText: 'a - b' }], path: 'add.ts' }, tool: 'edit' },
      { args: { command: 'cat add.ts > copy.ts' }, tool: 'bash' },
      { text: 'Fixed.' },
    ],
  );
  const own = await desk.file('copy.ts').text();
  await desk.file('copy.ts').write('changed in the editor\n');
  const second = await desk.run(
    ['resume', 'what is in it?'],
    [{ args: { path: 'copy.ts' }, tool: 'read' }, { repeat: 'results' }],
  );

  expect(own).toContain('a + b');
  expect(getFolder(first.events)).toBe(desk.repo);
  expect(second.text).toContain('changed in the editor');
});

test('sees a save of the developer while it works', async () => {
  const desk = await createDesk();
  const running = await desk.start(
    ['run', ...LOCAL, 'wait for it'],
    [
      {
        args: { command: 'touch ready; until [ -e saved.txt ]; do sleep 0.1; done; cat saved.txt' },
        tool: 'bash',
      },
      { repeat: 'results' },
    ],
  );
  await waitForFile(desk.file('ready'));

  await desk.file('saved.txt').write('from the editor');
  const { text } = await finish(running);

  expect(text).toContain('from the editor');
});

test('does not send a home folder to a sandbox', async () => {
  const desk = await createDesk();

  const { exitCode, problem } = await desk.run(
    ['run', ...LOCAL, 'hi'],
    [],
    path.join(desk.home, '..'),
  );

  expect(exitCode).toBe(1);
  expect(problem).toContain('cannot go into a sandbox');
});

test('does not send the home folder, also when Udon keeps its files somewhere else', async () => {
  const elsewhere = await mkdtemp(path.join(tmpdir(), 'udon-elsewhere-'));
  const desk = await createDesk(elsewhere);

  const { exitCode, problem } = await desk.run(
    ['run', ...LOCAL, 'hi'],
    [],
    path.join(desk.repo, '..'),
  );
  await rm(elsewhere, { force: true, recursive: true });

  expect(exitCode).toBe(1);
  expect(problem).toContain('cannot go into a sandbox');
});

test('does not send the files of Udon when a link leads to them', async () => {
  const elsewhere = await mkdtemp(path.join(tmpdir(), 'udon-elsewhere-'));
  const real = path.join(elsewhere, 'real');
  await mkdir(real);
  await symlink(real, path.join(elsewhere, 'link'));
  const desk = await createDesk(path.join(elsewhere, 'link', 'home'));

  const { exitCode, problem } = await desk.run(['run', ...LOCAL, 'hi'], [], real);
  await rm(elsewhere, { force: true, recursive: true });

  expect(exitCode).toBe(1);
  expect(problem).toContain('cannot go into a sandbox');
});

test('finds a private file in a signed commit, whatever git shows of a signature', async () => {
  const desk = await createDesk();
  await git(desk, 'init', '--quiet', '--initial-branch=main');
  await Bun.write(
    path.join(desk.home, '../.gitconfig'),
    '[user]\n  name = Dev\n  email = dev@localhost\n[log]\n  showSignature = true\n',
  );
  await desk.file('.gitignore').write('.env\n');
  await git(desk, 'add', '.');
  await git(desk, 'commit', '--quiet', '--message', 'Start');
  const sign = String.raw`awk '{ print } /^committer /{ print "gpgsig -----BEGIN PGP SIGNATURE-----\n \n x\n -----END PGP SIGNATURE-----" }'`;
  const steps = [
    'echo fake > .env; git add -f .env; git commit -qm secret',
    `git reset -q --soft "$(git cat-file commit HEAD | ${sign} | git hash-object -t commit -w --stdin)"`,
    'git rm -qf .env; git commit -qm gone',
  ];

  const { events } = await desk.run(
    ['run', ...LOCAL, 'commit'],
    [{ args: { command: steps.join('; ') }, tool: 'bash' }, { text: 'Ok' }],
  );

  const waiting = events.filter((event) => event.type === 'files_waiting');
  expect(waiting.at(-1)?.areCommitsUnsafe).toBe(true);
});

test('gives the agent no variable and no file of the developer', async () => {
  const desk = await createDesk();
  await desk.file('.env').write('KEY=private\n');
  await desk.file('.gitignore').write('.env\n');
  await git(desk, 'init', '--quiet');

  const { text } = await desk.run(
    ['run', ...LOCAL, 'look around'],
    [
      { args: { command: 'echo "secret: [$UDON_TEST_SECRET]"; ls -A' }, tool: 'bash' },
      { args: { path: '.env' }, tool: 'read' },
      { repeat: 'results' },
    ],
  );

  expect(text).toContain('secret: []');
  expect(text).toContain('README.md');
  expect(text).toContain('There is no file');
  expect(text).not.toContain('KEY=private');
});

test('lets the agent read a long output in the sandbox', async () => {
  const desk = await createDesk();
  const log = '.git/udon/output-*.log';

  const { text } = await desk.run(
    ['run', ...LOCAL, 'count'],
    [
      { args: { command: 'seq 1 60000' }, tool: 'bash' },
      {
        args: {
          command: `grep -c . ${log}; git status --short --untracked-files=all | grep -c udon`,
        },
        tool: 'bash',
      },
      { repeat: 'results' },
    ],
  );

  expect(text).toMatch(/\/\.git\/udon\/output-[\w-]+\.log/u);
  // All lines are there, and git does not see the file.
  expect(text).toContain('60000\n0');
});

test('copies a second work folder of git without a tie to the first', async () => {
  const desk = await createDesk();
  await git(desk, 'init', '--quiet', '--initial-branch=main');
  await git(desk, 'add', '.');
  await git(desk, 'commit', '--quiet', '--message', 'Start');
  const place = path.join(desk.home, '..', 'second');
  await git(desk, 'worktree', 'add', '--quiet', '-b', 'side', place);
  await Bun.write(path.join(place, 'README.md'), '# Changed\n');
  const other = await desk.start(
    ['run', 'wait'],
    [
      { args: { command: 'touch ../ready; until [ -e ../go ]; do sleep 0.1; done' }, tool: 'bash' },
      { text: 'Ok' },
    ],
    place,
  );
  await waitForFile(Bun.file(path.join(place, '../ready')));

  const { events, exitCode } = await desk.run(
    ['run', ...LOCAL, 'commit it'],
    [
      { args: { command: 'git commit --quiet --all --message Done' }, tool: 'bash' },
      { text: 'Ok' },
    ],
    place,
  );

  await Bun.write(path.join(place, '../go'), '');
  await finish(other);
  const folder = getFolder(events);
  expect(exitCode).toBe(0);
  await expect(git(folder, 'log', '--format=%s %D')).resolves.toMatch(/^Done HEAD -> side/u);
  await expect(git(folder, 'show', 'HEAD:README.md')).resolves.toBe('# Changed\n');
  await expect(git(place, 'log', '--format=%s')).resolves.toBe('Start\n');
  await expect(Bun.file(path.join(place, 'README.md')).text()).resolves.toBe('# Changed\n');
});

test('opens a session from before the sandbox', async () => {
  const desk = await createDesk();
  await desk.run(['run', 'the word is noodle'], [{ text: 'Noted.' }]);
  await makeOld(desk);

  const { events, text } = await desk.run(['resume', 'which word?'], [{ repeat: 'messages' }]);

  expect(getFolder(events)).toBe(desk.repo);
  expect(text).toContain('the word is noodle');
});

test('refuses a sandbox that it does not know', async () => {
  const desk = await createDesk();

  const { exitCode, problem } = await desk.run(['run', '--sandbox', 'moon', 'hi'], []);

  expect(exitCode).not.toBe(0);
  expect(problem).toContain('It knows: local');
});

test('stops the servers when the developer leaves, and tells the agent once', async () => {
  const desk = await createDesk();

  await desk.run(['run', ...LOCAL, 'start it'], [SERVER, { text: 'It runs.' }]);
  const isLeft = isRunning(await findServer(desk));
  const next = await desk.run(['resume', 'go on'], [{ repeat: 'messages' }]);
  const last = await desk.run(['resume', 'and now?'], [{ text: 'Fine.' }]);

  const { command } = SERVER.args;
  expect(isLeft).toBe(false);
  expect(next.events).toContainEqual({ command, state: 'server', type: 'leftover_command' });
  expect(next.text).toContain('Udon stopped what these commands had started');
  expect(last.events.filter(({ type }) => type === 'leftover_command')).toBeEmpty();
});

function getFolder(events: readonly UdonEvent[]): string {
  const opened = events.find((event) => event.type === 'session_opened');
  if (opened === undefined) {
    throw new Error('No session was opened.');
  }
  return opened.folder;
}

/** The process id of the one server. */
async function findServer({ home }: Desk): Promise<number> {
  const [box = ''] = await readdir(path.join(home, 'sandboxes'));
  return Number(await Bun.file(path.join(home, 'sandboxes', box, 'files', 'up')).text());
}

function isRunning(id: number): boolean {
  try {
    return process.kill(id, 0);
  } catch {
    return false;
  }
}

/** The record as Udon wrote it before it knew jobs. */
async function makeOld({ home }: Desk): Promise<void> {
  const [file = ''] = await Array.fromAsync(
    new Bun.Glob('**/record.db').scan({ absolute: true, cwd: home }),
  );
  using database = new Database(file, { strict: true });
  database.run('DROP TABLE jobs; DROP INDEX open_commands; ALTER TABLE commands DROP COLUMN rest');
  for (const column of ['stop_reason', 'away', 'side_note', 'decisions', 'last_check', 'flow']) {
    database.run(`ALTER TABLE sessions DROP COLUMN ${column}`);
  }
  const places = 'trusted_ports trusted_projects project_places recipe_projects remote_places';
  for (const table of `${places} given_secrets read_notes trusted_jobs session_names`.split(' ')) {
    database.run(`DROP TABLE ${table}`);
  }
  database.run('PRAGMA user_version = 1');
}

async function git(place: Desk | string, ...args: readonly string[]): Promise<string> {
  const cwd = typeof place === 'string' ? place : place.repo;
  const person = ['-c', 'user.name=Dev', '-c', 'user.email=dev@example.com'];
  const run = Bun.spawn(['git', ...person, ...args], {
    cwd,
    env: { ...Bun.env, GIT_CONFIG_GLOBAL: '/dev/null' },
    windowsHide: true,
  });
  return run.stdout.text();
}
