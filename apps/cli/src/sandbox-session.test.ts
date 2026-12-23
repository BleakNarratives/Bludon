import { Database } from 'bun:sqlite';
import { expect, setDefaultTimeout, test } from 'bun:test';
import { readdir } from 'node:fs/promises';
import path from 'node:path';

import type { UdonEvent } from '@udon/events';

import { createDesk } from './desk.fixture.ts';
import type { Desk } from './desk.fixture.ts';

// Each test runs the real command, also on a busy computer.
setDefaultTimeout(30_000);

const ENTER = '\r';
const LOCAL = ['--sandbox', 'local'] as const;
/** Starts a server in the background, and waits until it runs. It ends by itself after a while. */
const SERVER = {
  args: {
    command: `'${process.execPath}' -e "Bun.serve({ fetch: () => new Response(), port: 0 }); await Bun.write('up', String(process.pid)); setTimeout(process.exit, 60000)" >/dev/null 2>&1 & until [ -s up ]; do sleep 0.1; done`,
  },
  tool: 'bash',
} as const;

test('works in a copy of the project, and goes on there after a restart', async () => {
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
  const second = await desk.run(
    ['resume', 'what is in it?'],
    [{ args: { path: 'copy.ts' }, tool: 'read' }, { repeat: 'results' }],
  );

  const folder = getFolder(first.events);
  await expect(Bun.file(path.join(folder, 'copy.ts')).text()).resolves.toContain('a + b');
  await expect(desk.file('add.ts').text()).resolves.toContain('a - b');
  await expect(desk.file('copy.ts').exists()).resolves.toBe(false);
  expect(getFolder(second.events)).toBe(folder);
  expect(second.text).toContain('a + b');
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

  const { events, exitCode } = await desk.run(
    ['run', ...LOCAL, 'commit it'],
    [
      { args: { command: 'git commit --quiet --all --message Done' }, tool: 'bash' },
      { text: 'Ok' },
    ],
    place,
  );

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

test('asks the developer when both change the same line', async () => {
  const desk = await createDesk();
  await desk.file('name.txt').write('old\n');
  // A save that comes a moment later would reach the command, and then there is nothing to ask.
  const asDeveloper = `echo mine > "$(echo '${desk.home}'/jobs/*/repo)/name.txt"`;
  await using screen = await desk.open(
    [
      { args: { command: `echo agent > name.txt; ${asDeveloper}` }, tool: 'bash' },
      { text: 'Done.' },
    ],
    LOCAL,
  );
  await screen.waitFor('What should we make?');
  await screen.press(`name it${ENTER}`);
  await screen.waitFor('name.txt waits for you');
  await screen.waitFor('What is next?');
  await screen.press(`/questions${ENTER}`);
  await screen.waitFor('keep yours');
  await screen.press('\u001B[B');
  await screen.press(ENTER);
  await screen.waitFor("name.txt has the agent's text now.");

  await expect(readJobFile(desk, 'name.txt')).resolves.toBe('agent\n');
});

test('shows the machine and the servers of the sandbox', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([SERVER, { text: 'It runs.' }], LOCAL);
  await screen.waitFor('What should we make?');
  await screen.press(`start it${ENTER}`);
  await screen.waitFor('It runs.');

  await screen.press(`/sandbox${ENTER}`);
  const shown = await screen.waitFor('servers');
  const labels = await screen.waitFor('%     memory');
  expect(shown).toMatch(/local\s+your computer/u);
  expect(shown).toMatch(/cpu \d+ cores\s+\d+%/u);
  expect(shown).toMatch(/:\d+\s+bun/u);
  expect(labels).toMatch(/local sandbox\s+cpu \d+%\s+memory \d+%\s+:\d+/u);
});

test('names the folder of the job only once, and keeps the servers, after another model', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([SERVER, { text: 'Hello.' }], LOCAL);
  await screen.waitFor('What should we make?');
  await screen.press(`one${ENTER}`);
  await screen.waitFor('What is next?');
  const server = await findServer(desk);

  await screen.press(`/model${ENTER}`);
  await screen.waitFor('in use');
  await screen.press(ENTER);
  await screen.waitFor('from now on');
  await screen.press(`/sandbox${ENTER}`);
  const shown = await screen.waitFor('servers');
  const wasRunning = isRunning(server);
  await screen.press('\u0003');
  await screen.exited;

  expect(shown.split('Udon works in a copy')).toHaveLength(2);
  expect(wasRunning).toBe(true);
  expect(isRunning(server)).toBe(false);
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

test('says that a session without a sandbox works in the folder', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([]);
  await screen.waitFor('What should we make?');

  await screen.press(`/sandbox${ENTER}`);

  await expect(screen.waitFor('works right in your folder')).resolves.toContain('--sandbox local');
});

test('leaves nothing behind when nobody wrote a message', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([], LOCAL);
  await screen.waitFor('What should we make?');
  await screen.press(`/sandbox${ENTER}`);
  await screen.waitFor('servers');

  await screen.press('\u0003');
  await screen.exited;

  await expect(readdir(path.join(desk.home, 'jobs'))).resolves.toBeEmpty();
  await expect(readdir(path.join(desk.home, 'sandboxes'))).resolves.toBeEmpty();
});

function getFolder(events: readonly UdonEvent[]): string {
  const opened = events.find((event) => event.type === 'session_opened');
  if (opened === undefined) {
    throw new Error('No session was opened.');
  }
  return opened.folder;
}

/** Reads a file of the only job. */
async function readJobFile({ home }: Desk, name: string): Promise<string> {
  const [session = ''] = await readdir(path.join(home, 'jobs'));
  return Bun.file(path.join(home, 'jobs', session, 'repo', name)).text();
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
  database.run('DROP TABLE jobs');
  database.run('DROP INDEX open_commands');
  database.run('ALTER TABLE commands DROP COLUMN rest');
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
