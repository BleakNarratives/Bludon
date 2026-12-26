import { expect, setDefaultTimeout, test } from 'bun:test';

import type { FakeStep } from '@udon/model-fake';

import { createDesk } from './desk.fixture.ts';
import type { UdonScreen } from './terminal.fixture.ts';

// Each test runs the real command, also on a busy computer.
setDefaultTimeout(120_000);

const ENTER = '\r';
const ESC = '\u001B';
const SHIFT_TAB = '\u001B[Z';
const YES = '\u0012';
const PAINT = { args: { command: 'echo red > wall.txt' }, tool: 'bash' } as const;
const RESULTS = { repeat: 'results' } as const;
const DONE = 'What is next?';

/** The modes come one after the other: free, auto, manual. */
async function choose(screen: UdonScreen, mode: 'auto' | 'manual'): Promise<void> {
  await screen.waitFor('free mode');
  await screen.press(SHIFT_TAB);
  await screen.waitFor('auto mode');
  if (mode === 'manual') {
    await screen.press(SHIFT_TAB);
    await screen.waitFor('manual mode');
  }
}

test('a command runs in manual mode after a yes, and the same one asks only once', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([PAINT, PAINT, { text: 'Painted.' }]);
  await choose(screen, 'manual');

  await screen.press(`paint${ENTER}`);
  const asked = await screen.waitFor('Run this command?');
  const before = await desk.file('wall.txt').exists();
  await screen.press(YES);
  await screen.waitFor('Painted.');

  expect(asked).toContain('echo red > wall.txt');
  expect(before).toBeFalse();
  await expect(desk.file('wall.txt').text()).resolves.toBe('red\n');
});

test('a command does not run in manual mode after a no, and the agent hears it', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([PAINT, RESULTS]);
  await choose(screen, 'manual');

  await screen.press(`paint${ENTER}`);
  await screen.waitFor('Run this command?');
  await screen.press(ESC);
  await screen.waitFor('The developer said no to this step');

  await expect(desk.file('wall.txt').exists()).resolves.toBeFalse();
});

test.each<[string, FakeStep, string, readonly string[]]>([
  [
    'a new file',
    { args: { content: 'red', path: 'wall.txt' }, tool: 'write' },
    'Write this file?',
    ['wall.txt', '+red'],
  ],
  [
    'a file with a false command beside it',
    { args: { command: 'ls', content: 'red', path: 'a.txt' }, tool: 'write' },
    'Write this file?',
    ['red', 'a.txt'],
  ],
  [
    'a change',
    {
      args: { edits: [{ newText: '# A wall', oldText: '# A project' }], path: 'README.md' },
      tool: 'edit',
    },
    'Change this file?',
    ['README.md', '-# A project', '+# A wall'],
  ],
  [
    'a command with hidden signs',
    { args: { command: 'echo a\u001B]0;; echo b\u0007' }, tool: 'bash' },
    'Run this command?',
    [String.raw`echo a\u{1b}]0;; echo b\u{7}`],
  ],
])('manual mode shows all of %s', async (...[, call, question, parts]) => {
  const desk = await createDesk();
  await using screen = await desk.open([call, { text: 'Done.' }]);
  await choose(screen, 'manual');

  await screen.press(`go${ENTER}`);
  const shown = await screen.waitFor(question);
  // A long line continues in the next one.
  const asked = shown.replaceAll(/\s/gu, '');

  expect(parts.filter((part) => !asked.includes(part.replaceAll(' ', '')))).toStrictEqual([]);
});

test('manual mode does not ask for a command that only looks', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([{ args: { command: 'ls' }, tool: 'bash' }, RESULTS]);
  await choose(screen, 'manual');

  await screen.press(`look${ENTER}`);

  await expect(screen.waitFor(DONE)).resolves.toContain('README.md');
});

test.each([
  // More stands behind a command that only looks.
  'ls && echo red > wall.txt',
  // The settings of a repository can name a program that git runs.
  'git status',
])('manual mode asks for %s', async (command) => {
  const desk = await createDesk();
  await using screen = await desk.open([{ args: { command }, tool: 'bash' }, RESULTS]);
  await choose(screen, 'manual');

  await screen.press(`look${ENTER}`);

  await expect(screen.waitFor('Run this command?')).resolves.toContain(command);
});

test.each<[string, readonly FakeStep[], boolean, string]>([
  ['runs what', [{ small: '{"decision":"allow","reason":"Fine."}' }], true, 'no output'],
  ['stops what', [{ small: '{"decision":"block","reason":"Red is bad."}' }], false, 'Red is bad.'],
  ['stops all when', [{ small: 'Hm.' }], false, 'gave no answer'],
])('auto mode %s the small model decides, case %#', async (...[, small, runs, said]) => {
  const desk = await createDesk();
  await using screen = await desk.open([PAINT, RESULTS, ...small]);
  await choose(screen, 'auto');

  await screen.press(`paint${ENTER}`);
  const shown = await screen.waitFor(DONE);

  expect(shown).toContain(said);
  await expect(desk.file('wall.txt').exists()).resolves.toBe(runs);
});

test('auto mode lets the agent write in the project without the small model', async () => {
  const desk = await createDesk();
  const call = { args: { content: 'red', path: 'wall.txt' }, tool: 'write' };
  await using screen = await desk.open([call, { text: 'Painted.' }]);
  await choose(screen, 'auto');

  await screen.press(`paint${ENTER}`);
  await screen.waitFor(DONE);

  await expect(desk.file('wall.txt').text()).resolves.toBe('red');
});

test('the next Udon keeps the mode', async () => {
  const desk = await createDesk();
  const first = await desk.open([]);
  await choose(first, 'manual');
  await first.press(`/exit${ENTER}`);
  await first.exited;

  await using screen = await desk.open([]);

  await expect(screen.waitFor('manual mode')).resolves.not.toContain('free mode');
});
