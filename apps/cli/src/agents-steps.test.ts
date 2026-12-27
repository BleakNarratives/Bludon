import { expect, setDefaultTimeout, test } from 'bun:test';

import { createCopyWork, findPainted, leaveWorking, PAINT, useManualMode } from './away.fixture.ts';
import { createDesk, waitForEnd } from './desk.fixture.ts';

// Each test runs the real command in a terminal, also on a busy computer.
setDefaultTimeout(120_000);

const ENTER = '\r';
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
  await list.press(CTRL_R);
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
  await list.press(CTRL_R);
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
