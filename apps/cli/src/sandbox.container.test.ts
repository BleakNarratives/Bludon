import { Database } from 'bun:sqlite';
import { describe, expect, it, setDefaultTimeout, test } from 'bun:test';
import { mkdtemp, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { readSandboxes, removeSandboxes } from './containers.fixture.ts';
import { createDesk, finish, waitForFile } from './desk.fixture.ts';
import type { Desk } from './desk.fixture.ts';
import { writeRecipe } from './recipe.fixture.ts';
import type { UdonScreen } from './terminal.fixture.ts';

setDefaultTimeout(120_000);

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

  it('opens the servers of the allowed recipe, and another one only after a click', async () => {
    const [allowed, added] = [findFreePort(), findFreePort()];
    // Without a program that opens a browser, the click only opens the port.
    const desk = await createDesk(undefined, await linkPrograms('docker', 'git'));
    await writeRecipe(desk, `servers:\n  web: ${describeServer(allowed)}`);
    await desk.tell(['environment', ...DOCKER], '');
    const command = `echo '  other: ${describeServer(added)}' >> .udon/environment.yaml`;
    await using screen = await desk.open(
      [
        { args: { command }, tool: 'bash' },
        { args: { command: 'true' }, tool: 'bash' },
        { text: 'It runs.' },
      ],
      DOCKER,
    );
    const shown = await showServers(screen);

    const before = await Promise.all([look(allowed), look(added)]);
    await screen.press(clickOn(shown, `:${added} `));
    await screen.waitUntilGone('click to open');
    const after = await look(added);
    await screen.press('\u0003');
    await screen.exited;
    const end = await look(allowed);
    await removeSandboxes(desk);

    expect(before).toStrictEqual(['# A project\n', 'closed']);
    expect(after).toBe('# A project\n');
    expect(end).toBe('closed');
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
  const desk = await createDesk(undefined, await linkPrograms('git'));

  const { exitCode, problem } = await desk.run(['run', '--sandbox', sandbox, 'hi'], []);

  expect(exitCode).toBe(1);
  expect(problem).toContain(reason);
});

test('opens a session from when a local sandbox was a plain folder', async () => {
  const desk = await createDesk();
  await desk.run(['run', '--sandbox', 'local:folder', 'hi'], [{ text: 'Hello.' }]);
  using record = new Database(path.join(desk.home, 'state/record.db'));
  record.run("UPDATE jobs SET provider = 'local'");
  record.run('DROP TABLE trusted_ports');
  record.run('DROP TABLE trusted_projects');
  record.run('PRAGMA user_version = 3');

  const { events } = await desk.run(['resume', 'again'], [{ text: 'Hello.' }]);

  expect(events[0]).toMatchObject({ sandbox: 'local:folder' });
});

async function waitUntilForgotten(desk: Desk): Promise<void> {
  const end = performance.now() + 30_000;
  while (readSandboxes(desk).some((sandbox) => sandbox !== '')) {
    if (performance.now() > end) {
      throw new Error('The old container is still there after 30 seconds.');
    }
    await Bun.sleep(100);
  }
}

/** Lets the agent work, and then opens the panel of the sandbox. */
async function showServers(screen: UdonScreen): Promise<string> {
  await screen.waitFor('What should we make?');
  await screen.press('start it\r');
  await screen.waitFor('It runs.');
  await screen.press('/sandbox\r');
  return screen.waitFor('click to open');
}

function describeServer(port: number): string {
  return `{ run: python3 -m http.server ${port}, port: ${port} }`;
}

function findFreePort(): number {
  using server = Bun.serve({ fetch: () => new Response(), port: 0 });
  return Number(server.port);
}

/** Reads a file of the project through a port of this computer. */
async function look(port: number): Promise<string> {
  try {
    const response = await fetch(`http://localhost:${port}/README.md`);
    return await response.text();
  } catch {
    return 'closed';
  }
}

/** The bytes of a click on the last place that shows this text. A terminal counts from 1. */
function clickOn(shown: string, text: string): string {
  const lines = shown.split('\n');
  const row = lines.findLastIndex((line) => line.includes(text) && line.includes('click to open'));
  const place = `${lines[row]?.indexOf(text) ?? 0};${row + 1}`;
  return `\u001B[<0;${place}M\u001B[<0;${place}m`;
}

async function linkPrograms(...names: readonly string[]): Promise<string> {
  const programs = await mkdtemp(path.join(tmpdir(), 'udon-programs-'));
  await Promise.all(
    names.map(async (name) => symlink(String(Bun.which(name)), path.join(programs, name))),
  );
  return programs;
}
