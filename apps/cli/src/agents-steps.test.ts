import { expect, setDefaultTimeout, test } from 'bun:test';

import { createCopyWork, findPainted, leaveWorking, PAINT, useManualMode } from './away.fixture.ts';
import { createDesk, waitForEnd } from './desk.fixture.ts';
import type { Desk } from './desk.fixture.ts';

// Each test runs the real command in a terminal, also on a busy computer.
setDefaultTimeout(120_000);

const ENTER = '\r';
const DOWN = '\u001B[B';
const CTRL_C = '\u0003';
const CTRL_O = '\u000F';
const CTRL_R = '\u0012';
const CTRL_S = '\u0013';

test('stops an agent from the list, and it goes on after a message', async () => {
  const desk = await createDesk();
  await leaveWorking(desk, 'paint the wall');
  await using list = await desk.open([{ text: 'On it again.' }], ['agents']);
  await list.waitFor('1 working');
  await list.press(CTRL_S);
  const stopped = await list.waitFor('You stopped');
  await desk.file('pid').write(await desk.file('started').text());
  const end = await waitForEnd(desk);
  await list.press(ENTER);
  const chat = await list.waitFor('You stopped this session');
  await list.press(`go on${ENTER}`);

  await expect(list.waitFor('On it again.')).resolves.toContain('go on');
  expect(end).toBe('gone');
  expect(stopped).toContain('paint the wall');
  expect(stopped).not.toContain('needs you');
  expect(chat).not.toContain('It is painted.');
});

test('asks in the list before a step in manual mode, and does it after a yes', async () => {
  const desk = await createDesk();
  await useManualMode(desk);
  await using list = await desk.open(createCopyWork(), ['agents']);
  await list.waitFor('no agents yet');
  await list.press(`paint the wall${ENTER}`);
  const asked = await list.waitFor('It asks: Run this command? echo blue > wall.txt');
  const before = await findPainted(desk);
  await list.press(CTRL_O);
  await list.waitFor('ctrl+r runs it');
  await list.press(CTRL_R);
  await list.waitFor('1 ready');

  expect(asked).toContain('Needs you');
  expect(before).toBeUndefined();
  await expect(findPainted(desk)).resolves.toBeDefined();
});

test('tells the agent about a no from the list', async () => {
  const desk = await createDesk();
  await useManualMode(desk);
  await using list = await desk.open([PAINT, { repeat: 'results' }], ['agents']);
  await list.waitFor('no agents yet');
  await list.press(`paint the wall${ENTER}`);
  await list.waitFor('It asks:');
  await list.press(CTRL_O);
  await list.waitFor('ctrl+r runs it');
  await list.press('\u001B');
  await list.waitFor('1 ready');

  await expect(list.waitFor('The developer said no')).resolves.toContain('paint the wall');
  await expect(findPainted(desk)).resolves.toBeUndefined();
});

test('keeps a question when the terminal closes, and never does the step in the project', async () => {
  const desk = await createDesk();
  await useManualMode(desk);
  // The step that waits does not run in the project. In the copy, the agent wants it again.
  const first = await desk.open([PAINT, PAINT, { text: 'It is painted.' }]);
  await first.waitFor('manual mode');
  await first.press(`paint the wall${ENTER}`);
  await first.waitFor('ctrl+r runs it');
  await first[Symbol.asyncDispose]();

  await using list = await desk.open([], ['agents']);
  await list.waitFor('It asks:');
  // The chat of the session asks the same.
  await list.press(ENTER);
  await list.waitFor('ctrl+r runs it');
  await list.press(CTRL_R);
  await list.waitFor('It is painted.');

  await expect(desk.file('wall.txt').exists()).resolves.toBe(false);
  await expect(findPainted(desk)).resolves.toBeDefined();
});

test('a yes counts only for the question that the developer read', async () => {
  const desk = await createDesk();
  await useManualMode(desk);
  const red = { args: { command: 'echo red > wall.txt' }, tool: 'bash' } as const;
  await askAndLeave(desk, [PAINT, PAINT]);
  await using list = await desk.open([], ['agents']);
  await list.waitFor('It asks: Run this command? echo blue');
  await list.press(CTRL_O);
  await list.waitFor('ctrl+r runs it');
  // Meanwhile the session ends, and a new process of it asks something else.
  await stopInChat(desk);
  await askAndLeave(desk, [red, red], ['--continue']);
  await using news = await desk.open([], ['agents']);
  await news.waitFor('It asks: Run this command? echo red');

  await list.press(CTRL_R);
  await list.waitFor('This question was gone');
  await list.press(DOWN);

  await expect(list.waitFor('It asks: Run this command? echo red')).resolves.toContain('Needs you');
  await expect(findPainted(desk)).resolves.toBeUndefined();
});

/** Opens the session, stops its work and leaves, so its process ends. */
async function stopInChat(desk: Desk): Promise<void> {
  await using screen = await desk.open([], ['--continue']);
  await screen.waitFor('ctrl+r runs it');
  await screen.press(CTRL_C);
  await screen.waitFor('ctrl+c again leaves');
  await screen.waitFor('What is next?');
  await screen.press(CTRL_C);
  await screen.exited;
}

/** The agent wants a step, and then the terminal closes. */
async function askAndLeave(
  desk: Desk,
  answers: Parameters<Desk['open']>[0],
  args: readonly string[] = [],
): Promise<void> {
  await using screen = await desk.open(answers, args);
  await screen.waitFor('manual mode');
  await screen.press(`paint the wall${ENTER}`);
  await screen.waitFor('ctrl+r runs it');
}
