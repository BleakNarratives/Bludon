import { expect, setDefaultTimeout, test } from 'bun:test';

import { createDesk } from './desk.fixture.ts';
import { ENTER, findText } from './share.fixture.ts';
import type { UdonScreen } from './terminal.fixture.ts';

// Each test runs the real command in a terminal, also on a busy computer.
setDefaultTimeout(120_000);

const LAST_LINE = 'until [ -e go ]';
const COMMAND = `echo 1\necho 2\necho 3\necho 4\n${LAST_LINE}; do sleep 0.1; done`;
const STEPS = [{ args: { command: COMMAND }, tool: 'bash' }, { repeat: 'messages' }] as const;

/** Presses and releases the mouse on this text. A terminal counts from 1. */
async function click(screen: UdonScreen, text: string): Promise<void> {
  const { column, row } = findText(await screen.waitFor(text), text);
  const place = `${column + 1};${row + 1}`;
  await screen.press(`\u001B[<0;${place}M\u001B[<0;${place}m`);
}

test('says which messages wait, and which ones Udon has read', async () => {
  const desk = await createDesk();
  await using screen = await desk.open(STEPS);
  await screen.waitFor('What should we make?');
  await screen.press(`start${ENTER}`);
  await screen.waitFor('runs a command');
  await screen.press(`one${ENTER}`);
  await screen.press(`two${ENTER}`);
  const waiting = await screen.waitFor('esc reads your 2 messages now');
  await desk.file('go').write('');
  const read = await screen.waitFor('Udon has read it', 2);

  expect(waiting.split('waits, Udon reads it')).toHaveLength(3);
  expect(read).not.toContain('waits, Udon reads it');
});

test('a click opens the whole command, while it runs and after that', async () => {
  const desk = await createDesk();
  await using screen = await desk.open(STEPS);
  await screen.waitFor('What should we make?');
  await screen.press(`start${ENTER}`);

  const closed = await screen.waitFor('2 more lines');
  await click(screen, '2 more lines');
  await screen.waitFor(LAST_LINE);
  await desk.file('go').write('');
  await screen.waitFor('What is next?');
  await click(screen, '2 more lines');

  expect(closed).not.toContain(LAST_LINE);
  await expect(screen.waitFor(LAST_LINE)).resolves.toContain('echo 4');
});
