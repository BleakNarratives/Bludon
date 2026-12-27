import { expect, setDefaultTimeout, test } from 'bun:test';
import path from 'node:path';

import { createDesk } from './desk.fixture.ts';
import type { Desk } from './desk.fixture.ts';
import type { UdonScreen } from './terminal.fixture.ts';

// Each test runs the real command in a terminal, also on a busy computer.
setDefaultTimeout(120_000);

const CTRL_X = '\u0018';
const DOWN = '\u001B[B';
const ENTER = '\r';

/** The developer can write such a file by hand too. */
async function keepOwn(desk: Desk, name: string, text: string): Promise<Bun.BunFile> {
  const file = Bun.file(path.join(desk.home, 'memory/personal', `${name}.md`));
  await file.write(text);
  return file;
}

async function openMemories(desk: Desk): Promise<UdonScreen> {
  const screen = await desk.open([]);
  await screen.waitFor('What should we make?');
  await screen.press(`/memories${ENTER}`);
  return screen;
}

test('shows what later sessions know, and all of one memory', async () => {
  const desk = await createDesk();
  const fact = 'Always use bun here.';
  await desk.run(
    ['run', fact],
    [{ args: { fact, name: 'bun', scope: 'project' }, tool: 'remember' }, { text: 'It is done.' }],
  );
  await keepOwn(desk, 'tone', 'Short answers.\n\nThe long\u200B story of the tone.');
  await using screen = await openMemories(desk);

  const list = await screen.waitFor('Memories  2');
  await screen.press(DOWN);
  await screen.press(ENTER);
  // A sign that nobody can see shows its number.
  const one = await screen.waitFor(String.raw`The long\u{200b} story of the tone.`);
  await screen.press(ENTER);

  expect(list).toMatch(/This project[^]*Always use bun here\.[^]*You, in every project[^]*Short/u);
  expect(list).not.toContain('story of the tone');
  expect(one).toContain('Short answers.');
  await expect(screen.waitFor('Memories  2')).resolves.toContain('Always use bun here.');
});

test('deletes a memory only after the second key', async () => {
  const desk = await createDesk();
  const first = await keepOwn(desk, 'a-first', 'Short answers.');
  const second = await keepOwn(desk, 'b-second', 'No emojis.');
  await using screen = await openMemories(desk);
  await screen.waitFor('Memories  2');
  await screen.press(CTRL_X);
  await screen.waitFor('Delete "Short answers."?');
  // Another key is a no.
  await screen.press(DOWN);
  await screen.waitFor('Memories  2');
  await screen.press(CTRL_X);
  await screen.waitFor('Delete "No emojis."?');
  await screen.press(CTRL_X);
  const shown = await screen.waitFor('Deleted.');

  expect(shown).toContain('Short answers.');
  expect(shown).not.toContain('No emojis.');
  await expect(first.exists()).resolves.toBe(true);
  await expect(second.exists()).resolves.toBe(false);
});

test('keeps a memory that changed after the developer read it', async () => {
  const desk = await createDesk();
  const file = await keepOwn(desk, 'tone', 'Short answers.');
  await using screen = await openMemories(desk);
  await screen.waitFor('Memories  1');
  await screen.press(CTRL_X);
  await screen.waitFor('ctrl+x again');
  await file.write('Long answers.');
  await screen.press(CTRL_X);

  await expect(screen.waitFor('It changed in the meantime')).resolves.toContain('Long answers.');
  await expect(file.text()).resolves.toBe('Long answers.');
});
