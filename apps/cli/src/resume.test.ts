import { expect, setDefaultTimeout, test } from 'bun:test';

import { createDesk } from './desk.fixture.ts';
import type { Finished } from './desk.fixture.ts';

// Each test runs the real command in a terminal, also on a busy computer.
setDefaultTimeout(120_000);

const ENTER = '\r';
const CONTROL_C = '\u0003';

test('opens the last session with --continue, and names it at the end', async () => {
  const desk = await createDesk();
  const id = readId(await desk.run(['run', 'the word is noodle'], [{ text: 'Noted.' }]));

  await using screen = await desk.open([{ repeat: 'messages' }], ['--continue']);
  await screen.waitFor('Noted.');
  await screen.press(`what is the word?${ENTER}`);
  await screen.waitFor('What is next?');
  await screen.press(CONTROL_C);

  await expect(screen.exited).resolves.toBe(0);
  expect(screen.readOutput()).toContain(`udon --resume ${id}`);
});

test('shows the sessions with --resume, and opens one by its id', async () => {
  const desk = await createDesk();
  const id = readId(await desk.run(['run', 'the first job'], [{ text: 'One is done.' }]));
  await desk.run(['run', 'the second job'], [{ text: 'Two is done.' }]);

  await using list = await desk.open([], ['--resume']);
  await using first = await desk.open([], ['--resume', id]);

  await expect(list.waitFor('the first job')).resolves.toContain('the second job');
  await expect(list.waitFor('Two is done.')).resolves.toContain('your folder');
  await expect(first.waitFor('One is done.')).resolves.not.toContain('Two is done.');
});

test('finds a session by what was said in it', async () => {
  const desk = await createDesk();
  await desk.run(['run', 'the first job'], [{ text: 'The reason was a noodle.' }]);
  await desk.run(['run', 'the second job'], [{ text: 'Two is done.' }]);

  await using list = await desk.open([], ['--resume']);
  await list.waitFor('Two is done.');
  await list.press('noodle');

  await expect(list.waitFor('The reason was a')).resolves.not.toContain('the second job');

  await list.press(' and rice');
  await expect(list.waitFor('Nothing here')).resolves.not.toContain('The reason was a');
});

test('opens a session from another folder in its own folder', async () => {
  const desk = await createDesk();
  const id = readId(await desk.run(['run', 'the first job'], [{ text: 'One is done.' }]));
  const elsewhere = await createDesk(desk.home);

  const write = { args: { content: 'hi', path: 'new.txt' }, tool: 'write' };
  await elsewhere.run(['--resume', id, 'write it'], [write, { text: 'Done.' }]);

  await expect(desk.file('new.txt').text()).resolves.toBe('hi');
});

test('says at once that there is no such session', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([], ['--continue']);

  await expect(screen.exited).resolves.toBe(1);
  expect(screen.readOutput()).toContain('There is no session for');
});

function readId({ events }: Finished): string {
  const opened = events.find((event) => event.type === 'session_opened');
  return opened?.sessionId ?? '';
}
