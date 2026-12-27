import { expect, setDefaultTimeout, test } from 'bun:test';

import { FleetStory } from '@udon/events';
import type { Fleet, UdonEvent } from '@udon/events';

import { createDesk } from './desk.fixture.ts';

// Each test runs the real command, also on a busy computer.
setDefaultTimeout(120_000);

const CONTROL_R = '\u0012';
const ENTER = '\r';
const PLAN = `## Contract
A lamp has a color.

## Check: colors
Parts: lamp
Each color is a warm one.

## Part: lamp
Files: src/lamp.ts
Makes the lamp.

## Part: shade
Files: src/shade.ts
Makes the shade.
`;
const RULES = `fleet:
  auto: false
  split: Each lamp is one part.
  checks:
    secrets: No password is in the code.
`;

function readFleet(events: readonly UdonEvent[]): Fleet | undefined {
  return events.findLast((event) => event.type === 'fleet')?.fleet;
}

function readStory(events: readonly UdonEvent[]): FleetStory {
  const story = new FleetStory();
  for (const event of events) {
    if (event.type === 'part_news') {
      story.add(event.news);
    }
  }
  return story;
}

function write(
  path: string,
  content: string,
): { args: { content: string; path: string }; tool: string } {
  return { args: { content, path }, tool: 'write' };
}

test('gives a finding to the writer when the lead agrees', async () => {
  const desk = await createDesk();
  const { events } = await desk.run(
    ['/fleet make a lamp'],
    [
      { text: PLAN },
      { does: write('src/lamp.ts', 'cold blue'), part: 'lamp' },
      // The finding can come before or after its end, so it says twice what it got.
      { does: { repeat: 'messages' }, part: 'lamp' },
      { does: { text: 'Ready.' }, part: 'shade' },
      { asks: 'warm one', sees: 'cold blue', watch: 'note: Blue is cold.' },
      { text: '## To: lamp\nFindings: 1\n' },
      { does: { repeat: 'messages' }, part: 'lamp' },
      { text: 'All is there.' },
      { text: 'All is there.' },
    ],
  );

  expect(readFleet(events)?.findings).toMatchObject([
    { check: 'colors', part: 'lamp', state: 'sent', text: 'Blue is cold.' },
  ]);
  const said = readStory(events)
    .read('lamp')
    .findLast(({ kind }) => kind === 'message');
  // The writer gets the words of the check, also when the lead does not repeat them.
  expect(said?.text).toContain('- Blue is cold.');
});

test('reads the files of a part when it is ready', async () => {
  const desk = await createDesk();
  await desk.file('src/lamp.ts').write('cold blue');
  const { events } = await desk.run(
    ['/fleet make a lamp'],
    [
      { text: PLAN },
      // No word of the writer names the color, so only the file shows it.
      { does: { text: 'Ready.' }, part: 'lamp' },
      { does: { text: 'Ready.' }, part: 'shade' },
      { asks: 'warm one', sees: 'cold blue', watch: 'note: Blue is cold.\nnote: It is dark.' },
      { text: 'Blue is what they want.' },
    ],
  );

  expect(readFleet(events)?.findings).toMatchObject([
    { check: 'colors', part: 'lamp', text: 'Blue is cold.' },
    { check: 'colors', part: 'lamp', text: 'It is dark.' },
  ]);
});

test('drops a finding that the lead does not agree with', async () => {
  const desk = await createDesk();
  const { events, text } = await desk.run(
    ['/fleet make a lamp'],
    [
      { text: PLAN },
      { does: write('src/lamp.ts', 'cold blue'), part: 'lamp' },
      { does: { text: 'Ready.' }, part: 'lamp' },
      { does: { text: 'Ready.' }, part: 'shade' },
      { asks: 'warm one', sees: 'cold blue', watch: 'note: Blue is cold.' },
      { repeat: 'messages' },
      { text: 'Blue is what they want.' },
    ],
  );

  expect(text).toContain('Blue is cold.');
  expect(readFleet(events)?.findings).toMatchObject([{ state: 'dropped' }]);
  await expect(desk.file('src/lamp.ts').text()).resolves.toBe('cold blue');
});

test('lets a check read only its own parts', async () => {
  const desk = await createDesk();
  const { events } = await desk.run(
    ['/fleet make a lamp'],
    [
      { text: PLAN },
      { does: { text: 'Ready.' }, part: 'lamp' },
      { does: write('src/shade.ts', 'cold blue'), part: 'shade' },
      { does: { text: 'Ready.' }, part: 'shade' },
      { asks: 'warm one', sees: 'cold blue', watch: 'note: Blue is cold.' },
      { text: 'All is there.' },
    ],
  );

  expect(readFleet(events)).toMatchObject({ checks: [{ name: 'colors' }], findings: [] });
});

test('tells the lead when a check could not read the work', async () => {
  const desk = await createDesk();
  const { events, text } = await desk.run(
    ['/fleet make a lamp'],
    [
      { text: PLAN },
      { does: { text: 'I use cold blue.' }, part: 'lamp' },
      { does: { text: 'Ready.' }, part: 'shade' },
      // It tries again until the end, and never gets an answer.
      ...Array.from({ length: 9 }, () => ({ sees: 'cold blue', watch: null })),
      { repeat: 'messages' },
    ],
  );

  expect(readFleet(events)?.checks[0]?.problem).toContain('gave no answer');
  expect(text).toContain('These checks did not read all');
});

test('reads again what a check could not read, and then nothing is left out', async () => {
  const desk = await createDesk();
  const { events } = await desk.run(
    ['/fleet make a lamp'],
    [
      { text: PLAN },
      { does: { text: 'I use cold blue.' }, part: 'lamp' },
      { does: { text: 'Ready.' }, part: 'shade' },
      { sees: 'cold blue', watch: null },
      { sees: 'cold blue', watch: null },
      { sees: 'cold blue', watch: 'note: Blue is cold.' },
      { text: 'All is there.' },
      { text: 'All is there.' },
    ],
  );

  expect(readFleet(events)).toMatchObject({
    checks: [{ name: 'colors', problem: '' }],
    findings: [{ text: 'Blue is cold.' }],
  });
});

test('tells the lead when a check reads no part', async () => {
  const desk = await createDesk();
  const { text } = await desk.run(
    ['/fleet make a lamp'],
    [
      { text: PLAN.replace('Parts: lamp', 'Parts: lantern') },
      { does: { text: 'Ready.' }, part: 'lamp' },
      { does: { text: 'Ready.' }, part: 'shade' },
      { repeat: 'messages' },
    ],
  );

  expect(text).toContain('colors (no part has the name');
});

test('reads a part that is written already when the lead repairs its name', async () => {
  const desk = await createDesk();
  const { events } = await desk.run(
    ['/fleet make a lamp'],
    [
      { text: PLAN.replace('Parts: lamp', 'Parts: lantern') },
      { does: { text: 'I use cold blue.' }, part: 'lamp' },
      { does: { text: 'Ready.' }, part: 'shade' },
      { text: '## Check: colors\nParts: lamp\n' },
      { asks: 'warm one', sees: 'cold blue', watch: 'note: Blue is cold.' },
      { text: 'All is there.' },
    ],
  );

  expect(readFleet(events)).toMatchObject({
    checks: [{ name: 'colors', problem: '' }],
    findings: [{ part: 'lamp', text: 'Blue is cold.' }],
  });
});

test('works by the rules of the project after a yes', async () => {
  const desk = await createDesk();
  await desk.file('.udon/config.yaml').write(RULES);
  await using screen = await desk.open([
    { text: PLAN },
    { does: write('src/lamp.ts', 'password = 1234'), part: 'lamp' },
    { does: { text: 'Ready.' }, part: 'lamp' },
    // A fleet that is over in a moment never shows its screen.
    {
      does: { ...write('src/shade.ts', 'const shade = 1;\n'.repeat(60)), tokensPerSecond: 60 },
      part: 'shade',
    },
    { does: { text: 'Ready.' }, part: 'shade' },
    { asks: 'No password', sees: '1234', watch: 'note: A password is in the code.' },
    { text: 'It is only an example.' },
    { text: 'All is there.' },
  ]);
  await screen.waitFor('What should we make?');
  await screen.press(`/fleet make a lamp${ENTER}`);
  await screen.waitFor('Work by the rules of this project?');
  await screen.press(CONTROL_R);

  await screen.waitFor('◇ secrets');
  const shown = await screen.waitFor('1 dropped');
  // The project wants no check that the lead adds.
  expect(shown).not.toContain('◇ colors');
});

test('shows no control characters of a model', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([
    { text: PLAN },
    { does: { text: 'QUESTION: Which \u001B[31mred?' }, part: 'lamp' },
    { does: { ...write('src/shade.ts', 'x'.repeat(4000)), tokensPerSecond: 60 }, part: 'shade' },
    { text: 'I think about it.' },
  ]);
  await screen.waitFor('What should we make?');
  await screen.press(`/fleet make a lamp${ENTER}`);

  const shown = await screen.waitFor('asks: Which');
  expect(shown).toContain('asks: Which red?');
});

test('goes without the rules of the project when nobody allowed them', async () => {
  const desk = await createDesk();
  await desk.file('.udon/config.yaml').write(RULES);
  const { events, text } = await desk.run(['/fleet make a lamp'], [{ repeat: 'messages' }]);

  expect(text).not.toContain('Each lamp is one part.');
  const told = events.find((event) => event.type === 'watchers');
  expect(told?.problem).toContain('The lead decides alone');
});

test('says that a yes to the rules also starts the agents that watch', async () => {
  const desk = await createDesk();
  await desk.file('.udon/config.yaml').write(`${RULES}jobs:
  build:
  safety:
    watch: build
    look-for: No password.
`);
  await using screen = await desk.open([{ text: PLAN }]);
  await screen.waitFor('What should we make?');
  await screen.press(`/fleet make a lamp${ENTER}`);
  await screen.waitFor('Let these agents watch the work?');
  await screen.press('\u001B');

  const shown = await screen.waitFor('Use these rules, and let agents watch?');
  expect(shown).toContain('They read all that the agent thinks');
});
