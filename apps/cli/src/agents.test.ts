import { expect, setDefaultTimeout, test } from 'bun:test';
import path from 'node:path';

import { createDesk, waitForFile } from './desk.fixture.ts';
import type { Desk } from './desk.fixture.ts';

// Each test runs the real command in a terminal, also on a busy computer.
setDefaultTimeout(120_000);

const ENTER = '\r';
const CTRL_X = '\u0018';
const DOWN = '\u001B[B';
const LEFT = '\u001B[D';
const RIGHT = '\u001B[C';

test('shows the agents of all projects, and follows them until they are ready', async () => {
  const first = await createDesk();
  const second = await createDesk(first.home);
  await leaveWorking(first, 'paint the wall');
  await leaveWorking(second, 'fix the door');

  await using list = await second.open([], ['agents']);
  await list.waitFor('Works now');
  const before = await list.waitFor('paint the wall');
  await first.file('go').write('');
  const after = await list.waitFor('Ready to look at');
  await second.file('go').write('');
  await list.waitUntilGone('Works now');

  expect(before).toContain('fix the door');
  expect(before).toContain('repo   no sandbox');
  expect(after).toContain('Works now');
});

test('opens an agent of another project, and then nobody waits for a look any more', async () => {
  const first = await createDesk();
  const second = await createDesk(first.home);
  await leaveWorking(first, 'paint the wall');
  await using screen = await second.open([], ['agents']);
  await screen.waitFor('paint the wall');
  await screen.press(ENTER);
  await screen.waitUntilGone('new agents:');
  await first.file('go').write('');
  const shown = await screen.waitFor('It is painted.');
  await screen.press('\u0003');
  await screen.exited;

  await using list = await second.open([], ['agents']);

  expect(shown).toContain('paint the wall');
  await expect(list.waitFor('Describe a task')).resolves.toContain('no agents yet');
});

test('lets the open session work on when the developer goes to another agent', async () => {
  const first = await createDesk();
  const second = await createDesk(first.home);
  await leaveWorking(first, 'paint the wall');
  await using screen = await second.open(createWork());
  await screen.waitFor('What should');
  await screen.press(`fix the door${ENTER}`);
  await waitForFile(second.file('started'));
  await screen.press(`/agents${ENTER}`);
  await screen.waitFor('1 working');
  await screen.press(DOWN);
  await screen.press(ENTER);
  await screen.waitUntilGone('new agents:');
  await screen.waitFor('paint the wall');
  await screen.press(`/agents${ENTER}`);

  await expect(screen.waitFor('Works now')).resolves.toContain('fix the door');
});

test('starts agents from their own screen, and leaves the folder of the developer alone', async () => {
  const desk = await createDesk();
  await using list = await desk.open(createCopyWork(), ['agents']);
  await list.waitFor('no agents yet');
  await list.press(`paint the wall${ENTER}`);
  await list.waitFor('Ready to look at');
  const first = await list.waitFor('It is painted.');
  await list.press(`fix the door${ENTER}`);
  const both = await list.waitFor('2 ready');

  expect(first).toContain('Ready to look at');
  expect(first).not.toContain('failed');
  expect(both).toContain('paint the wall');
  expect(both).toContain('fix the door');
  await expect(desk.file('wall.txt').exists()).resolves.toBe(false);
});

test('starts the agent also when the developer leaves at once', async () => {
  const desk = await createDesk();
  await using list = await desk.open(createCopyWork(), ['agents']);
  await list.waitFor('no agents yet');
  await list.press(`paint the wall${ENTER}`);
  await list.press('\u0003');
  await list.exited;

  await using next = await desk.open([], ['agents']);
  const shown = await next.waitFor('1 ready');

  expect(shown).toContain('paint the wall');
});

test('goes back to the list with the left arrow, and the work of the chat goes on', async () => {
  const desk = await createDesk();
  await using screen = await desk.open(createWork());
  await screen.waitFor('What should');
  await screen.press(`paint the wall${ENTER}`);
  await waitForFile(desk.file('started'));
  await screen.press(LEFT);
  const list = await screen.waitFor('Open here');
  await screen.press(RIGHT);
  await screen.waitUntilGone('Open here');
  await desk.file('go').write('');
  const chat = await screen.waitFor('It is painted.');

  expect(list).toMatch(/paint the wall .*repo {3}no sandbox/u);
  expect(chat).toContain('paint the wall');
});

test('starts agents in the first project, also after a look at another one', async () => {
  const first = await createDesk();
  const second = await createDesk(first.home);
  await second.file('second.md').write('');
  await leaveWorking(first, 'paint the wall');
  await using screen = await second.open(createCopyWork(), ['agents']);
  await screen.waitFor('paint the wall');
  await screen.press(ENTER);
  await screen.waitUntilGone('new agents:');
  await first.file('go').write('');
  await screen.waitFor('It is painted.');
  await screen.press(LEFT);
  await screen.waitFor('Open here');
  await screen.press(`fix the door${ENTER}`);
  await screen.waitFor('1 ready');
  const jobs = path.join(first.home, 'jobs');
  const [painted = ''] = await Array.fromAsync(new Bun.Glob('*/*/wall.txt').scan(jobs));
  const copy = path.join(jobs, path.dirname(painted));

  await expect(Bun.file(path.join(copy, 'second.md')).exists()).resolves.toBe(true);
});

test('deletes an agent that works, with its copy, after a second ctrl+x', async () => {
  const desk = await createDesk();
  await using list = await desk.open(createWork(), ['agents']);
  await list.waitFor('no agents yet');
  await list.press(`paint the wall${ENTER}`);
  await list.waitFor('1 working');
  await list.press(CTRL_X);
  const question = await list.waitFor('ctrl+x again');
  await list.press(CTRL_X);
  await list.waitFor('no agents yet');
  // The row goes first, and this line stays until all is deleted.
  await list.waitUntilGone('Deletes "paint the wall"');
  const left = await Array.fromAsync(new Bun.Glob('{jobs,state/files}/**').scan(desk.home));
  const talks = await Array.fromAsync(new Bun.Glob('state/transcripts/*').scan(desk.home));

  expect(question).toContain('Delete "paint the wall" with its copy');
  expect([...left, ...talks]).toStrictEqual([]);
});

test('deletes nothing when another key follows ctrl+x', async () => {
  const desk = await createDesk();
  await using list = await desk.open(createCopyWork(), ['agents']);
  await list.waitFor('no agents yet');
  await list.press(`paint the wall${ENTER}`);
  await list.waitFor('1 ready');
  await list.press(CTRL_X);
  await list.waitFor('ctrl+x again');
  await list.press(DOWN);
  await list.waitUntilGone('ctrl+x again');
  await list.press(CTRL_X);

  await expect(list.waitFor('ctrl+x again')).resolves.toContain('1 ready');
});

test('deletes the open chat from the list of the sessions', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([{ text: 'Hello back.' }]);
  await screen.waitFor('What should');
  await screen.press(`hello${ENTER}`);
  await screen.waitFor('Hello back.');
  await screen.press(`/sessions${ENTER}`);
  await screen.waitFor('this one');
  await screen.press(CTRL_X);
  await screen.waitFor('ctrl+x again');
  await screen.press(CTRL_X);
  await screen.waitFor('Nothing here');
  await screen.press('\u001B');

  await expect(screen.waitFor('What should')).resolves.not.toContain('Hello back.');
});

test('keeps the left arrow for the text in the box', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([{ text: 'Hello back.' }]);
  await screen.waitFor('What should');
  await screen.press('helo');
  await screen.press(LEFT);
  await screen.press('l');

  await expect(screen.waitFor('hello')).resolves.not.toContain('new agents:');
});

test('opens a chat from the screen of the agents', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([{ text: 'Hello back.' }], ['agents']);
  await screen.waitFor('no agents yet');
  await screen.press('\u001B');
  await screen.waitFor('What should');
  await screen.press(`hello${ENTER}`);

  await expect(screen.waitFor('Hello back.')).resolves.toContain('hello');
});

test('says that a session needs the developer when its process broke', async () => {
  const desk = await createDesk();
  await leaveWorking(desk, 'paint the wall');
  process.kill(Number(await desk.file('started').text()), 'SIGKILL');

  await using list = await desk.open([], ['agents']);
  await list.waitFor('Needs you');
  await list.press(ENTER);

  await expect(list.waitFor('broke off in the middle')).resolves.toContain('paint the wall');
});

test('does not take a wrong command for a message', async () => {
  const desk = await createDesk();

  const { exitCode, shown } = await desk.tell(['agnets'], '', [{ text: 'Never said.' }]);

  expect(exitCode).toBe(1);
  expect(shown).toContain('Udon has no command "agnets"');
});

test('uses the model of the screen for a message on the command line', async () => {
  const desk = await createDesk();
  await Bun.write(path.join(desk.home, 'state/screen.json'), '{"model":"fake/scripted"}');

  const { events } = await desk.runWithoutModel(['paint the wall'], [{ text: 'Done.' }]);

  expect(events[0]).toMatchObject({ model: 'fake/scripted' });
});

/** The agent leaves a file where it works. */
function createCopyWork(): Parameters<Desk['open']>[0] {
  return [{ args: { command: 'echo blue > wall.txt' }, tool: 'bash' }, { text: 'It is painted.' }];
}

/** The first step says which process it belongs to, and ends when the test wants it. */
function createWork(): Parameters<Desk['open']>[0] {
  const command =
    'echo $PPID > started.new; mv started.new started; for turn in $(seq 600); do [ -e go ] && break; sleep 0.1; done';
  return [{ args: { command }, tool: 'bash' }, { text: 'It is painted.' }];
}

async function leaveWorking(desk: Desk, message: string): Promise<void> {
  await using screen = await desk.open(createWork());
  await screen.waitFor('What should');
  await screen.press(`${message}${ENTER}`);
  await waitForFile(desk.file('started'));
  await screen.press(`/background${ENTER}`);
  await screen.exited;
}
