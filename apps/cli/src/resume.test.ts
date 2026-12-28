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
  // The answer repeats the question. Before the end of the turn, the key only stops the work.
  await screen.waitFor('what is the word?', 2);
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
  await expect(list.waitFor('Two is done.')).resolves.toContain('no sandbox');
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

test('leaves at once while the session still opens', async () => {
  const desk = await createDesk();
  const id = readId(await desk.run(['run', 'the first job'], [{ text: 'One is done.' }]));
  await using screen = await desk.open([], ['--resume', id]);
  const host = await waitForHost(id);
  // It stands still, so the session cannot open before the developer leaves.
  process.kill(host, 'SIGSTOP');
  await screen.waitFor('Write at any time');
  await screen.press(CONTROL_C);
  const exitCode = await Promise.race([screen.exited, Bun.sleep(10_000)]);
  process.kill(host, 'SIGKILL');

  expect(exitCode).toBe(0);
  expect(screen.readOutput()).toContain(`udon --resume ${id}`);
});

test('says at once that there is no such session', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([], ['--continue']);

  await expect(screen.exited).resolves.toBe(1);
  expect(screen.readOutput()).toContain('There is no session for');
});

/** Gives the process of a session as soon as it starts. */
async function waitForHost(id: string): Promise<number> {
  let found = '';
  while (found === '') {
    found = await Bun.$`pgrep -f ${`host ${id}`}`.nothrow().text();
  }
  return Number(found);
}

function readId({ events }: Finished): string {
  const opened = events.find((event) => event.type === 'session_opened');
  return opened?.sessionId ?? '';
}

test('shows how full the context of a session is before its next answer', async () => {
  const desk = await createDesk();
  const percent = readPercent(
    await desk.run(['run', 'soup '.repeat(20_000)], [{ text: 'That is a lot of soup.' }]),
  );

  await using screen = await desk.open([], ['--continue']);

  expect(percent).toBeGreaterThan(0);
  await expect(screen.waitFor(`context ${percent}%`)).resolves.toContain('a lot of soup.');
});

/** How full the context was at the end, as the screen writes it. */
function readPercent({ events }: Finished): number {
  const told = events.findLast((event) => event.type === 'context');
  return Math.round(told?.percent ?? 0);
}
