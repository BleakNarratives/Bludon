import { Database } from 'bun:sqlite';
import { describe, expect, it, setDefaultTimeout, test } from 'bun:test';
import { mkdtemp, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { createLocalSandboxes } from '@udon/sandbox-local';

import { createDesk, finish, waitForFile } from './desk.fixture.ts';
import type { Desk } from './desk.fixture.ts';

setDefaultTimeout(60_000);

const DOCKER = ['--sandbox', 'local:docker'] as const;

describe.skipIf(Bun.which('docker') === null)('a session in a container', () => {
  it('works on the project, but cannot reach the other files of the developer', async () => {
    const desk = await createDesk();
    const secret = path.join(desk.repo, '../secret.txt');
    await Bun.write(secret, 'of the developer');
    const running = await desk.start(
      ['run', ...DOCKER, 'look around'],
      [
        {
          args: {
            command: `cat '${secret}'; echo made > made.txt; until [ -e saved.txt ]; do sleep 0.1; done; cat saved.txt`,
          },
          tool: 'bash',
        },
        { repeat: 'results' },
      ],
    );
    // On a busy computer, the engine alone can take seconds to start a container.
    await waitForFile(desk.file('made.txt'), 40);

    await desk.file('saved.txt').write('from the editor');
    const { events, text } = await finish(running);
    await removeSandboxes(desk);

    expect(text).toContain('from the editor');
    expect(text).toContain('No such file');
    expect(text).not.toContain('of the developer');
    expect(events[0]).toMatchObject({ sandbox: 'local:docker' });
  });

  it('goes on in the same container after a restart', async () => {
    const desk = await createDesk();

    await desk.run(
      ['run', ...DOCKER, 'install'],
      [{ args: { command: 'echo installed > /opt/tool' }, tool: 'bash' }, { text: 'Ok' }],
    );
    const { text } = await desk.run(
      ['resume', 'is it there?'],
      [{ args: { command: 'cat /opt/tool' }, tool: 'bash' }, { repeat: 'results' }],
    );
    await removeSandboxes(desk);

    expect(text).toContain('installed');
  });

  it('loses an old container, and goes on in a new one', async () => {
    const desk = await createDesk();
    await desk.run(
      ['run', ...DOCKER, 'work'],
      [
        { args: { command: 'echo made > made.txt; echo 1 > /opt/tool' }, tool: 'bash' },
        { text: 'Ok' },
      ],
    );
    const [old = ''] = readSandboxes(desk);
    using record = new Database(path.join(desk.home, 'state/record.db'));
    record.run('UPDATE sessions SET used_at = 0');

    await using screen = await desk.open([]);
    await screen.waitFor('What should we make?');
    await waitUntilForgotten(desk);
    const left = await Bun.$`docker ps --all --quiet --filter name=udon-${old}`.text();
    const { text } = await desk.run(
      ['resume', 'is it there?'],
      [{ args: { command: 'cat made.txt /opt/tool' }, tool: 'bash' }, { repeat: 'results' }],
    );
    await removeSandboxes(desk);

    expect(old).not.toBe('');
    expect(left).toBe('');
    expect(text).toContain('made');
    expect(text).toContain('/opt/tool: No such file');
  });
});

test.each([
  ['local', 'No container engine runs on this computer'],
  ['local:docker', 'Docker is not installed'],
])('never works without a wall by itself: %s', async (sandbox, reason) => {
  const programs = await mkdtemp(path.join(tmpdir(), 'udon-programs-'));
  await symlink(String(Bun.which('git')), path.join(programs, 'git'));
  const desk = await createDesk(undefined, programs);

  const { exitCode, problem } = await desk.run(['run', '--sandbox', sandbox, 'hi'], []);

  expect(exitCode).toBe(1);
  expect(problem).toContain(reason);
});

test('opens a session from when a local sandbox was a plain folder', async () => {
  const desk = await createDesk();
  await desk.run(['run', '--sandbox', 'local:folder', 'hi'], [{ text: 'Hello.' }]);
  using record = new Database(path.join(desk.home, 'state/record.db'));
  record.run("UPDATE jobs SET provider = 'local'");
  record.run('PRAGMA user_version = 3');

  const { events } = await desk.run(['resume', 'again'], [{ text: 'Hello.' }]);

  expect(events[0]).toMatchObject({ sandbox: 'local:folder' });
});

/** A session keeps its container, and nothing of a test may stay on the computer. */
async function removeSandboxes(desk: Desk): Promise<void> {
  const docker = createLocalSandboxes(desk.home).find(({ name }) => name === 'local:docker');
  for (const sandbox of readSandboxes(desk)) {
    const found = await docker?.reopen(sandbox);
    await found?.destroy();
  }
}

function readSandboxes({ home }: Desk): readonly string[] {
  using record = new Database(path.join(home, 'state/record.db'), { readonly: true });
  const jobs = record.query<{ sandbox: string }, []>('SELECT sandbox FROM jobs').all();
  return jobs.map(({ sandbox }) => sandbox);
}

async function waitUntilForgotten(desk: Desk): Promise<void> {
  const end = performance.now() + 30_000;
  while (readSandboxes(desk).some((sandbox) => sandbox !== '')) {
    if (performance.now() > end) {
      throw new Error('The old container is still there after 30 seconds.');
    }
    await Bun.sleep(100);
  }
}
