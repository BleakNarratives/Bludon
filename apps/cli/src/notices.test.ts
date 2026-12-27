import { expect, setDefaultTimeout, test } from 'bun:test';
import path from 'node:path';

import type { FakeStep } from '@udon/model-fake';

import { createCopyWork, leaveWorking, useManualMode } from './away.fixture.ts';
import { createDesk } from './desk.fixture.ts';
import type { Desk } from './desk.fixture.ts';
import { startFlow } from './flow.fixture.ts';
import type { UdonScreen } from './terminal.fixture.ts';

// Each test runs the real command in a terminal, also on a busy computer.
setDefaultTimeout(120_000);

const ENTER = '\r';
/** What a terminal says when the developer goes to another window, and when they come back. */
const AWAY = '\u001B[O';
const BACK = '\u001B[I';
const BELL = '\u0007';
const ESCAPE = '\u001B';
const START = String.raw`\u001B\]`;
const END = String.raw`\u001B\\`;
/** Longer than a state needs to count. */
const WAIT_MS = 1500;
/** Every message that belongs to a protocol. It can also end with the sign of the bell. */
const PROTOCOLS = new RegExp(`${START}[^${BELL}${ESCAPE}]*(?:${BELL}|${END})`, 'gu');

test('calls the developer back when the work ends', async () => {
  const desk = await createDesk();
  await using screen = await work(desk, [{ text: 'All done.' }], AWAY);

  expect(countBells(screen)).toBe(1);
});

test('is quiet while the developer looks, also when they leave later', async () => {
  const desk = await createDesk();
  await using screen = await work(desk, [{ text: 'All done.' }], `${AWAY}${BACK}`);
  await screen.press(AWAY);
  await Bun.sleep(WAIT_MS);

  expect(countBells(screen)).toBe(0);
});

test('calls the developer back when a flow waits for a yes', async () => {
  const desk = await createDesk();
  await using screen = await startFlow(desk, [{ text: 'This is the plan.' }]);
  await screen.press(AWAY);
  await screen.waitFor('This is the plan.');
  await Bun.sleep(WAIT_MS);

  expect(countBells(screen)).toBe(1);
});

test('sends a notification with the name of the session to a terminal that knows them', async () => {
  const desk = await createDesk();
  const known = '\u001B]99;i=opentui-notifications:p=?;p=title,body\u001B\\';
  await using screen = await work(desk, [{ text: 'A secret answer.' }], `${known}${AWAY}`);

  const sent = readNotices(screen);
  expect(sent).toContain('Udon is done');
  expect(sent).toContain('do it');
  expect(sent.join('')).not.toContain('secret');
  expect(countBells(screen)).toBe(0);
});

test('stays quiet when the developer turned it off', async () => {
  const desk = await createDesk();
  await Bun.write(path.join(desk.home, 'config.yaml'), 'notifications: false\n');
  await using screen = await work(desk, [{ text: 'All done.' }], AWAY);

  expect(countBells(screen)).toBe(0);
});

test('calls the developer back without a screen, with nothing from the answer', async () => {
  const desk = await createDesk();
  await leaveWorking(desk, 'paint the wall');
  await desk.file('go').write('');

  await expect(waitForNotice(desk, 'paint the wall')).resolves.toContain('Udon is done');
  await expect(desk.readNotices()).resolves.not.toContain('It is painted');
});

test('calls the developer back when an agent without a screen asks', async () => {
  const desk = await createDesk();
  await useManualMode(desk);
  await using list = await desk.open(createCopyWork(), ['agents']);
  await list.waitFor('no agents yet');
  await list.press(`paint the wall${ENTER}`);
  await list.waitFor('It asks:');

  await expect(waitForNotice(desk, 'paint the wall')).resolves.toContain('Udon waits for you');
  await expect(desk.readNotices()).resolves.not.toContain('echo blue');
});

test('is quiet without a screen when the developer stops the agent or turned it off', async () => {
  const stopped = await createDesk();
  const off = await createDesk();
  await Bun.write(path.join(off.home, 'config.yaml'), 'notifications: false\n');
  await leaveWorking(stopped, 'paint the wall');
  await leaveWorking(off, 'fix the door');
  await off.file('go').write('');
  await using list = await stopped.open([], ['agents']);
  await list.waitFor('1 working');
  await list.press('\u0013');
  await list.waitFor('You stopped');
  await using other = await off.open([], ['agents']);
  await other.waitFor('1 ready');
  await Bun.sleep(WAIT_MS);

  await expect(stopped.readNotices()).resolves.toBe('');
  await expect(off.readNotices()).resolves.toBe('');
});

/** Another program shows the message, so it comes a moment later. */
async function waitForNotice(desk: Desk, text: string): Promise<string> {
  const deadline = performance.now() + 20_000;
  while (performance.now() < deadline) {
    const notices = await desk.readNotices();
    if (notices.includes(text)) {
      return notices;
    }
    await Bun.sleep(20);
  }
  throw new Error(`No notice with "${text}" came.`);
}

/** Does one request while the terminal says these things. */
async function work(desk: Desk, answers: readonly FakeStep[], says: string): Promise<UdonScreen> {
  const screen = await desk.open(answers);
  await screen.waitFor('What should we make?');
  await screen.press(says);
  await screen.press(`do it${ENTER}`);
  await screen.waitFor('What is next?');
  await Bun.sleep(WAIT_MS);
  return screen;
}

function countBells(screen: UdonScreen): number {
  return screen.readOutput().replaceAll(PROTOCOLS, '').split(BELL).length - 1;
}

/** The texts of the notifications. Each part has its own message, in base64. */
function readNotices(screen: UdonScreen): readonly string[] {
  return (screen.readOutput().match(PROTOCOLS) ?? [])
    .filter((one) => one.startsWith(`${ESCAPE}]99;`))
    .map((one) => Buffer.from(/;(?<text>[^;]*)$/u.exec(one)?.groups?.['text'] ?? '', 'base64'))
    .map((bytes) => bytes.toString());
}
