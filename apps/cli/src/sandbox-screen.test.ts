import { expect, setDefaultTimeout, test } from 'bun:test';
import { readdir } from 'node:fs/promises';
import path from 'node:path';

import type { UdonEvent } from '@udon/events';

import { createDesk, waitUntilGone } from './desk.fixture.ts';
import type { Desk } from './desk.fixture.ts';
import { ENTER, openMachine } from './move.fixture.ts';
import { isRunning } from './terminal.fixture.ts';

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

test('gives a second session in the same folder a copy', async () => {
  const desk = await createDesk();
  await using first = await desk.open([{ text: 'Hello.' }], LOCAL);
  await first.waitFor('What should we make?');
  await first.press(`hi${ENTER}`);
  await first.waitFor('Hello.');

  const second = await desk.run(
    ['run', ...LOCAL, 'write'],
    [{ args: { command: 'echo two > two.txt' }, tool: 'bash' }, { text: 'Ok' }],
  );

  const folder = getFolder(second.events);
  expect(second.events[0]).toMatchObject({ isCopy: true });
  await expect(Bun.file(path.join(folder, 'two.txt')).text()).resolves.toBe('two\n');
  await expect(desk.file('two.txt').exists()).resolves.toBe(false);
});

test('starts a new session in the folder that the old one had', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([{ text: 'Hello.' }], LOCAL);
  await screen.waitFor('What should we make?');
  await screen.press(`one${ENTER}`);
  await screen.waitFor('Hello.');

  await screen.press(`/new${ENTER}`);
  await screen.waitUntilGone('Hello.');
  await screen.press(`two${ENTER}`);
  const shown = await screen.waitFor('Hello.');

  expect(shown).toContain('two');
  expect(shown).not.toContain('works in a copy');
  await expect(readdir(path.join(desk.home, 'jobs'))).rejects.toThrow('ENOENT');
});

test('asks once when the agent deletes many files, and keeps them until then', async () => {
  const desk = await createDesk();
  const names = Array.from({ length: 30 }, (...[, index]) => `src/${index}.ts`);
  await Promise.all(names.map(async (name) => desk.file(name).write(name)));
  await using screen = await desk.open(
    [{ args: { command: 'rm -rf src' }, tool: 'bash' }, { text: 'All clean.' }],
    LOCAL,
  );
  await screen.waitFor('What should we make?');
  await screen.press(`clean up${ENTER}`);
  await screen.waitFor('The agent deleted 30 files');

  await screen.press(`/questions${ENTER}`);
  await screen.waitFor('30 deleted files');
  await expect(desk.file('src/29.ts').text()).resolves.toBe('src/29.ts');
  await screen.press('\u001B[B');
  await screen.press(ENTER);
  await screen.waitFor('The 30 files are deleted here too.');

  await expect(desk.file('src/29.ts').exists()).resolves.toBe(false);
});

test('asks the developer when both change the same line', async () => {
  const desk = await createDesk();
  await desk.file('name.txt').write('old\n');
  // A save that comes a moment later would reach the command, and then there is nothing to ask.
  const asDeveloper = `echo mine > '${desk.repo}/name.txt'`;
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

  await expect(desk.file('name.txt').text()).resolves.toBe('agent\n');
});

test('shows the machine and the servers of the sandbox', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([SERVER, { text: 'It runs.' }], LOCAL);
  await screen.waitFor('What should we make?');
  await screen.press(`start it${ENTER}`);
  await screen.waitFor('It runs.');

  await openMachine(screen);
  const shown = await screen.waitFor('servers');
  const labels = await screen.waitFor('%     memory');
  expect(shown).toMatch(/local · folder\s+your computer, no wall/u);
  expect(shown).toMatch(/cpu \d+ cores\s+\d+%/u);
  expect(shown).toMatch(/servers \/ports shows them\s+1/u);
  expect(labels).toMatch(/local · folder\s+cpu \d+%\s+memory \d+%\s+\S* ?:\d+/u);
});

test('lists each server, however many there are', async () => {
  const desk = await createDesk();
  const command = `'${process.execPath}' -e "
    const page = () => new Response('<p>', { headers: { 'content-type': 'text/html' } });
    Bun.serve({ fetch: page, port: 0 });
    for (let count = 0; count < 7; count += 1) Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { data() {} } });
    await Bun.write('up', '1');
    setTimeout(process.exit, 60000)" >/dev/null 2>&1 & until [ -s up ]; do sleep 0.1; done`;
  await using screen = await desk.open(
    [{ args: { command }, tool: 'bash' }, { text: 'They run.' }],
    LOCAL,
  );
  await screen.waitFor('What should we make?');
  await screen.press(`start them${ENTER}`);
  await screen.waitFor('8 ports');

  await screen.press(`/ports${ENTER}`);
  const shown = await screen.waitFor('web page');

  expect(shown).toContain('On your computer');
  expect(shown.match(/:\d+\s+bun\s/gu)).toHaveLength(8);
  expect(shown.match(/ localhost:\d+/gu)).toHaveLength(7);
});

test('keeps the servers and the folder after another model', async () => {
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
  await openMachine(screen);
  const shown = await screen.waitFor('servers');
  const wasRunning = isRunning(server);
  await screen.press('\u0003');
  await screen.exited;

  expect(shown).not.toContain('works in a copy');
  expect(wasRunning).toBe(true);
  await expect(waitUntilGone(server)).resolves.toBe('gone');
});

test('stops the servers when the developer leaves right after another model', async () => {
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
  await screen.press('\u0003');
  await screen.exited;

  await expect(waitUntilGone(server)).resolves.toBe('gone');
});

test('says that a session without a sandbox works in the folder', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([]);
  await screen.waitFor('What should we make?');

  await openMachine(screen);

  // The facts of the machine come a little later than the panel.
  await expect(screen.waitFor('/setup')).resolves.toContain('works right in your folder');
});

test('leaves nothing behind when nobody wrote a message', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([], LOCAL);
  await screen.waitFor('What should we make?');
  await openMachine(screen);
  await screen.waitFor('servers');

  await screen.press('\u0003');
  await screen.exited;

  await expect(desk.file('README.md').exists()).resolves.toBe(true);
  await expect(readdir(path.join(desk.home, 'sandboxes'))).resolves.toBeEmpty();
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
