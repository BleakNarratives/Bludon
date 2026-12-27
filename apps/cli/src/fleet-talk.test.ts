import { expect, setDefaultTimeout, test } from 'bun:test';

import { createDesk } from './desk.fixture.ts';

// Each test runs the real command, also on a busy computer.
setDefaultTimeout(120_000);

const DOWN = '\u001B[B';
const UP = '\u001B[A';
const HIGH = 120;
const ENTER = '\r';
const ESCAPE = '\u001B';
/** Long enough to do something in the middle. */
const LONG = 'const lamp = 1;\n'.repeat(400);
const PLAN = `## Contract
A lamp has a color.

## Part: lamp
Files: src/lamp.ts
Makes the lamp.

## Part: shade
Files: src/shade.ts
Makes the shade.
`;

function write(
  path: string,
  content: string,
): { args: { content: string; path: string }; tool: string } {
  return { args: { content, path }, tool: 'write' };
}

test('shows what an agent thinks', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([
    { text: PLAN },
    {
      does: {
        ...write('src/lamp.ts', LONG),
        thinking: 'A lamp needs a switch. '.repeat(100),
        tokensPerSecond: 60,
      },
      part: 'lamp',
    },
    { does: { text: 'Ready.' }, part: 'shade' },
  ]);
  await screen.waitFor('What should we make?');
  await screen.press(`/fleet make a lamp${ENTER}`);

  await expect(screen.waitFor('A lamp needs a switch.')).resolves.toContain('thinks');
});

test('gives one agent what the developer says to it, and tells the lead', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([
    { text: PLAN },
    // It still writes when the message comes.
    {
      does: { ...write('src/lamp.ts', LONG.slice(0, LONG.length / 8)), tokensPerSecond: 60 },
      part: 'lamp',
    },
    {
      does: { ...write('src/lamp.ts', 'a red lamp\n'.repeat(60)), tokensPerSecond: 60 },
      part: 'lamp',
    },
    { does: { text: 'It is red now.' }, part: 'lamp' },
    { does: { text: 'Ready.' }, part: 'shade' },
    { repeat: 'messages' },
  ]);
  await screen.waitFor('What should we make?');
  await screen.press(`/fleet make a lamp${ENTER}`);
  await screen.waitFor('ctrl+x stops lamp');
  // From the lead, down goes to the first agent.
  await screen.press(UP);
  await screen.waitFor('Tell the lead something');
  await screen.press(DOWN);
  await screen.waitFor('Tell lamp something');
  await screen.press(`paint it red${ENTER}`);

  await expect(screen.waitFor('not read yet')).resolves.toContain('paint it red');
  await expect(screen.waitUntilGone('not read yet')).resolves.toContain('paint it red');
  await screen.press(ESCAPE);
  // The lead repeats what it heard, which is more than a small window shows.
  screen.resize(HIGH);
  await expect(screen.waitFor('</report_of_shade')).resolves.toContain('paint it red');
});

test('answers the question of an agent without the lead', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([
    { text: PLAN },
    { does: { text: 'QUESTION: Which color?' }, part: 'lamp' },
    { does: { ...write('src/shade.ts', LONG), tokensPerSecond: 60 }, part: 'shade' },
    // The lead does not know it.
    { text: 'I look for the color.' },
    { does: write('src/lamp.ts', 'red'), part: 'lamp' },
    { does: { text: 'The lamp is red.' }, part: 'lamp' },
  ]);
  await screen.waitFor('What should we make?');
  await screen.press(`/fleet make a lamp${ENTER}`);
  await screen.waitFor('asks: Which color?');
  await screen.waitFor('ctrl+x stops shade');
  await screen.press(UP);
  await screen.waitFor('Tell lamp something');
  await screen.press(`red${ENTER}`);

  await screen.waitFor('The lamp is red.');
  await expect(desk.file('src/lamp.ts').text()).resolves.toBe('red');
});

test('shows what the developer says to the lead, and the answer', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([
    { text: PLAN },
    { does: { ...write('src/lamp.ts', LONG), tokensPerSecond: 60 }, part: 'lamp' },
    { does: { ...write('src/shade.ts', LONG), tokensPerSecond: 60 }, part: 'shade' },
    { text: 'Yes, it goes on.' },
  ]);
  await screen.waitFor('What should we make?');
  await screen.press(`/fleet make a lamp${ENTER}`);
  // It looks at a writer, and nobody chose one.
  await screen.waitFor('ctrl+x stops lamp');
  await screen.press(`does it go on?${ENTER}`);

  const shown = await screen.waitFor('Yes, it goes on.');
  expect(shown).toContain('you say');
  expect(shown).toContain('does it go on?');
});
