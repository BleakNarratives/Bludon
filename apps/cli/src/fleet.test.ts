import { expect, setDefaultTimeout, test } from 'bun:test';

import type { Fleet, UdonEvent } from '@udon/events';

import { createDesk } from './desk.fixture.ts';

// Each test runs the real command, also on a busy computer.
setDefaultTimeout(120_000);

const CONTROL_C = '\u0003';
const CONTROL_X = '\u0018';
const DOWN = '\u001B[B';
const UP = '\u001B[A';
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

function readFleets(events: readonly UdonEvent[]): readonly Fleet[] {
  return events.filter((event) => event.type === 'fleet').map(({ fleet }) => fleet);
}

function write(
  path: string,
  content: string,
): { args: { content: string; path: string }; tool: string } {
  return { args: { content, path }, tool: 'write' };
}

test('lets a small model write each part of the plan', async () => {
  const desk = await createDesk();
  const { events, text } = await desk.run(
    ['/fleet make a lamp'],
    [
      { text: PLAN },
      { does: write('src/lamp.ts', 'lamp'), part: 'lamp' },
      { does: { text: 'The lamp is there.' }, part: 'lamp' },
      { does: write('src/shade.ts', 'shade'), part: 'shade' },
      { does: { text: 'The shade is there.' }, part: 'shade' },
      { repeat: 'messages' },
    ],
  );

  await expect(desk.file('src/lamp.ts').text()).resolves.toBe('lamp');
  await expect(desk.file('src/shade.ts').text()).resolves.toBe('shade');
  // The lead hears what each writer said.
  expect(text).toMatch(/The lamp is there\..*The shade is there\./su);
  const ready = readFleets(events).find(({ stage }) => stage === 'joins');
  expect(ready?.parts.map(({ name, state }) => `${name} ${state}`)).toStrictEqual([
    'lamp done',
    'shade done',
  ]);
  expect(ready?.model).toBe('scripted-mini');
});

test('starts a writer before the plan is complete', async () => {
  const desk = await createDesk();
  const { events } = await desk.run(
    ['/fleet make a lamp'],
    [
      { text: PLAN + 'The shade is round. '.repeat(40), tokensPerSecond: 60 },
      { does: write('src/lamp.ts', 'lamp'), part: 'lamp' },
      { does: { text: 'Ready.' }, part: 'lamp' },
      { does: { text: 'Ready.' }, part: 'shade' },
      { text: 'All is there.' },
    ],
  );

  const whilePlanning = readFleets(events).filter(({ stage }) => stage === 'plans');
  expect(whilePlanning.at(-1)?.parts[0]).toMatchObject({ name: 'lamp', state: 'done' });
});

test('brings a question to the lead, and the answer to the writer that asked', async () => {
  const desk = await createDesk();
  const { events, text } = await desk.run(
    ['/fleet make a lamp'],
    [
      { text: PLAN },
      { does: { text: 'QUESTION: Which color?' }, part: 'lamp' },
      { does: { text: 'Ready.' }, part: 'shade' },
      { text: '## To: lamp\nIt is red.\n' },
      { does: { repeat: 'messages' }, part: 'lamp' },
      { repeat: 'messages' },
    ],
  );

  expect(
    readFleets(events).some(({ parts }) => parts.some(({ problem }) => problem === 'Which color?')),
  ).toBe(true);
  expect(text).toContain('Which color?');
  // The writer still knows its task when the answer comes.
  expect(text).toContain('Makes the lamp.');
  expect(text).toContain('It is red.');
});

test('sends the work back to its writer until the lead is content', async () => {
  const desk = await createDesk();
  const { events } = await desk.run(
    ['/fleet make a lamp'],
    [
      { text: PLAN },
      { does: { text: 'Ready.' }, part: 'lamp' },
      { does: { text: 'Ready.' }, part: 'shade' },
      { text: '## To: shade\nIt is too large.\n' },
      { does: write('src/shade.ts', 'small'), part: 'shade' },
      { does: { text: 'It is small now.' }, part: 'shade' },
      { text: 'All fits now.' },
    ],
  );

  await expect(desk.file('src/shade.ts').text()).resolves.toBe('small');
  expect(events.at(-1)).toMatchObject({ outcome: 'done', type: 'turn_ended' });
});

test('looks only at the path when a writer names its own file somewhere else', async () => {
  const desk = await createDesk();
  const args = { command: 'src/lamp.ts', content: 'of the lamp', path: 'src/shade.ts' };
  await desk.run(
    ['/fleet make a lamp'],
    [
      { text: PLAN },
      { does: { args, tool: 'write' }, part: 'lamp' },
      { does: { text: 'Ready.' }, part: 'lamp' },
      { does: { text: 'Ready.' }, part: 'shade' },
      { text: 'All fits.' },
    ],
  );

  await expect(desk.file('src/shade.ts').exists()).resolves.toBe(false);
});

test('keeps a writer out of the files of the others', async () => {
  const desk = await createDesk();
  const { text } = await desk.run(
    ['/fleet make a lamp'],
    [
      { text: PLAN },
      { does: write('src/shade.ts', 'of the lamp'), part: 'lamp' },
      { does: { repeat: 'results' }, part: 'lamp' },
      { does: { text: 'Ready.' }, part: 'shade' },
      { repeat: 'messages' },
    ],
  );

  expect(text).toContain('src/shade.ts belongs to another part.');
  await expect(desk.file('src/shade.ts').exists()).resolves.toBe(false);
});

test('lets the lead do a small request alone', async () => {
  const desk = await createDesk();
  const { events, text } = await desk.run(['/fleet make a lamp'], [{ text: 'It is done.' }]);

  expect(text).toBe('It is done.');
  expect(readFleets(events).at(-1)?.parts).toStrictEqual([]);
});

/** Two writers that write for a long time, and a lead that says what it heard. */
const SLOW = [
  { text: PLAN },
  { does: { ...write('src/lamp.ts', LONG), tokensPerSecond: 60 }, part: 'lamp' },
  { does: { ...write('src/shade.ts', LONG), tokensPerSecond: 60 }, part: 'shade' },
  { repeat: 'messages' },
] as const;

test('shows all agents at work, and the code while it is written', async () => {
  const desk = await createDesk();
  await using screen = await desk.open(SLOW);
  await screen.waitFor('What should we make?');
  await screen.press(`/fleet make a lamp${ENTER}`);

  await screen.waitFor('2 at work');
  await expect(screen.waitFor('const lamp = 1;', 3)).resolves.toMatch(/● lamp.*● shade/su);
  // The file is not there yet, so this is what the model writes at this moment.
  await expect(desk.file('src/lamp.ts').exists()).resolves.toBe(false);

  await screen.press(ESCAPE);
  await expect(screen.waitFor('/fleet shows all of them live')).resolves.toContain('fleet 0/2');
});

test('stops one agent, and the others go on', async () => {
  const desk = await createDesk();
  await using screen = await desk.open(SLOW);
  await screen.waitFor('What should we make?');
  await screen.press(`/fleet make a lamp${ENTER}`);
  await screen.waitFor('2 at work');
  await screen.waitFor('ctrl+x stops lamp');

  await screen.press(DOWN);
  await screen.waitFor('ctrl+x stops shade');
  await screen.press(CONTROL_X);

  await expect(screen.waitFor('1 stopped')).resolves.toContain('1 at work');
});

test('gives the lead what the developer says while the others write', async () => {
  const desk = await createDesk();
  await using screen = await desk.open(SLOW);
  await screen.waitFor('What should we make?');
  await screen.press(`/fleet make a lamp${ENTER}`);
  await screen.waitFor('waits for the others');

  await screen.press(`make it red${ENTER}`);
  await screen.press(ESCAPE);

  // The lead answers while the writers still write.
  await expect(screen.waitFor('The developer says')).resolves.toContain('make it red');
});

test('goes on after a stop, with the agents that the lead calls', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([
    ...SLOW.slice(0, 3),
    { text: '## To: lamp\nMake it small.\n' },
    { does: { repeat: 'messages' }, part: 'lamp' },
    { text: 'It is small now.' },
  ]);
  await screen.waitFor('What should we make?');
  await screen.press(`/fleet make a lamp${ENTER}`);
  await screen.waitFor('2 at work');
  await screen.waitFor('ctrl+x stops lamp');
  await screen.press(CONTROL_C);
  await screen.waitFor('2 stopped');

  await screen.press(`only a small lamp${ENTER}`);

  await expect(screen.waitFor('1 ready')).resolves.toContain('1 stopped');
  await screen.press(ESCAPE);
  await expect(screen.waitFor('It is small now.')).resolves.toContain('only a small lamp');
});

test('shows an earlier session with the words of the developer', async () => {
  const desk = await createDesk();
  await desk.run(['/fleet make a lamp'], [{ text: 'It is done.' }]);
  await using screen = await desk.open([], ['--continue']);

  const shown = await screen.waitFor('It is done.');
  expect(shown).toContain('/fleet make a lamp');
  expect(shown).not.toContain('[Udon fleet');
});

test('lets the lead call an agent again that was stopped before it started', async () => {
  const desk = await createDesk();
  // Only twelve write at the same moment, so the last one waits.
  const names = Array.from({ length: 13 }, (...[, index]) => `part-${index + 1}`);
  await using screen = await desk.open([
    {
      text: names.map((name) => `## Part: ${name}\nFiles: src/${name}.ts\nMakes it.\n`).join('\n'),
    },
    ...names.map((part) => ({
      does: { ...write(`src/${part}.ts`, LONG), tokensPerSecond: 60 },
      part,
    })),
    { text: '## To: part-13\nMake it after all.\n' },
  ]);
  await screen.waitFor('What should we make?');
  await screen.press(`/fleet make a lamp${ENTER}`);
  await screen.waitFor('12 at work · 1 waiting');
  await screen.waitFor('ctrl+x stops part-1');
  // From the first agent, up goes to the lead and then to the last one.
  await screen.press(UP);
  await screen.press(UP);
  await screen.waitFor('ctrl+x stops part-13');
  await screen.press(CONTROL_X);
  await screen.waitFor('1 stopped');

  await screen.press(`I want part 13${ENTER}`);

  await expect(screen.waitFor('1 waiting')).resolves.not.toContain('1 stopped');
});
