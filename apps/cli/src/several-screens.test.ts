import { expect, setDefaultTimeout, test } from 'bun:test';

import { createWork, useManualMode } from './away.fixture.ts';
import { createDesk, waitForFile } from './desk.fixture.ts';
import type { Desk } from './desk.fixture.ts';
import type { UdonScreen } from './terminal.fixture.ts';

setDefaultTimeout(120_000);

const CONTROL_R = '\u0012';
const ENTER = '\r';
const SHIFT_TAB = '\u001B[Z';

/** Opens the session of `first` on one more screen, from the list. */
async function openAgain(desk: Desk): Promise<UdonScreen> {
  const second = await desk.open([], ['--resume']);
  await second.waitFor('open elsewhere');
  await second.press(ENTER);
  return second;
}

test('two screens of one session show the same work, and both can write', async () => {
  const desk = await createDesk();
  await using first = await desk.open([...createWork(), { text: 'And the door too.' }]);
  await first.waitFor('What should');
  await first.press(`paint the wall${ENTER}`);
  await waitForFile(desk.file('started'));

  await using second = await openAgain(desk);
  await second.waitFor('paint the wall');
  await desk.file('go').write('');
  await second.waitFor('It is painted.');
  await first.waitFor('It is painted.');
  await second.press(`and the door${ENTER}`);

  await expect(first.waitFor('And the door too.')).resolves.toContain('and the door');
  await expect(second.waitFor('And the door too.')).resolves.toContain('and the door');
});

test('the first answer counts for all screens', async () => {
  const desk = await createDesk();
  await useManualMode(desk);
  const step = { args: { command: 'echo blue > wall.txt' }, tool: 'bash' };
  await using first = await desk.open([{ text: 'Hello.' }, step, { text: 'It is painted.' }]);
  await first.waitFor('What should');
  await first.press(`hello${ENTER}`);
  await first.waitFor('Hello.');
  await using second = await openAgain(desk);
  await second.waitFor('Hello.');
  await first.press(`paint the wall${ENTER}`);

  await first.waitFor('echo blue > wall.txt');
  await second.waitFor('echo blue > wall.txt');
  await second.press(CONTROL_R);

  await first.waitFor('It is painted.');
  await expect(desk.file('wall.txt').text()).resolves.toBe('blue\n');
});

test('the session goes on when one of its screens closes', async () => {
  const desk = await createDesk();
  await using first = await desk.open([{ text: 'Hello.' }, { text: 'Still here.' }]);
  await first.waitFor('What should');
  await first.press(`hello${ENTER}`);
  await first.waitFor('Hello.');
  const second = await openAgain(desk);
  await second.waitFor('Hello.');
  await second.press(`/exit${ENTER}`);
  await second.exited;

  await first.press(`and now${ENTER}`);

  await expect(first.waitFor('Still here.')).resolves.toContain('and now');
});

test('a mode that one screen chooses counts for all of them', async () => {
  const desk = await createDesk();
  await using first = await desk.open([{ text: 'Hello.' }]);
  await first.waitFor('What should');
  await first.press(`hello${ENTER}`);
  await first.waitFor('Hello.');
  await using second = await openAgain(desk);
  await second.waitFor('free mode');

  await second.press(SHIFT_TAB);

  await expect(first.waitUntilGone('free mode')).resolves.toContain('mode');
});
