import { expect, setDefaultTimeout, test } from 'bun:test';

import { createDesk } from './desk.fixture.ts';
import type { Desk } from './desk.fixture.ts';
import type { UdonScreen } from './terminal.fixture.ts';

// Each test runs the real command, also on a busy computer.
setDefaultTimeout(120_000);

const ENTER = '\r';
const CLEAR = '\u007F'.repeat(20);

async function sayHello(screen: UdonScreen): Promise<void> {
  await screen.waitFor('What should we make?');
  await screen.press(`hello${ENTER}`);
  await screen.waitFor('What is next?');
}

async function leave(screen: UdonScreen): Promise<void> {
  await screen.press(`/exit${ENTER}`);
  await screen.exited;
}

/** What the list of the sessions shows after a new start. */
async function readList(desk: Desk): Promise<string> {
  await using screen = await desk.open([], ['--resume']);
  await screen.waitFor('Sessions of this folder  1');
  return await screen.waitFor('Today');
}

test('a name that comes before the first message stands in the list', async () => {
  const desk = await createDesk();
  const screen = await desk.open([{ text: 'Hi.' }]);
  await screen.waitFor('What should we make?');
  await screen.press(`/rename Blue lamp${ENTER}`);
  await screen.waitFor('renamed');
  await sayHello(screen);
  await leave(screen);

  await expect(readList(desk)).resolves.toContain('Blue lamp');
});

test('a session that goes on has its name, and /rename changes it', async () => {
  const desk = await createDesk();
  const first = await desk.open([{ text: 'Hi.' }]);
  await sayHello(first);
  await first.press(`/rename Blue lamp${ENTER}`);
  await first.waitFor('renamed');
  await leave(first);

  const second = await desk.open([], ['--continue']);
  await second.waitFor('Blue lamp');
  await second.press(`/rename${ENTER}`);
  await second.waitFor('/rename Blue lamp');
  await second.press(` two${ENTER}`);
  await second.waitFor('renamed');
  await leave(second);

  await expect(readList(desk)).resolves.toContain('Blue lamp two');
});

test('without its name, a session has its first message in the list again', async () => {
  const desk = await createDesk();
  const screen = await desk.open([{ text: 'Hi.' }]);
  await sayHello(screen);
  await screen.press(`/rename Lamp${ENTER}`);
  await screen.waitFor('renamed');

  await screen.press(`/rename${ENTER}`);
  await screen.waitFor('/rename Lamp');
  await screen.press(CLEAR);
  await screen.press(`/rename ${ENTER}`);
  await screen.waitFor('no name now');
  await leave(screen);
  const list = await readList(desk);

  expect(list).toContain('hello');
  expect(list).not.toContain('Lamp');
});

test('a new session does not take the name of the one before', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([{ text: 'Hi.' }]);
  await sayHello(screen);
  await screen.press(`/rename Lamp${ENTER}`);
  await screen.waitFor('renamed');

  await screen.press(`/new${ENTER}`);

  await expect(screen.waitUntilGone('Lamp')).resolves.toContain('What should we make?');
});
