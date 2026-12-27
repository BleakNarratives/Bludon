import { expect, setDefaultTimeout, test } from 'bun:test';

import { createDesk } from './desk.fixture.ts';

// The test runs the real command, also on a busy computer.
setDefaultTimeout(120_000);

const PLAN = `## Contract
A lamp has one bulb.

## Part: lamp
Files: src/lamp.ts
Makes the lamp.

## Part: shade
Files: src/shade.ts
Makes the shade.
`;

const CHECKS = `jobs:
  build:
  audit:
    use: security-audit
fleet:
  auto: false
`;
const QUESTION = 'Work by the rules of this project?';

test('reads all parts together, and their writers repair what it finds', async () => {
  const desk = await createDesk();
  await desk.file('src/lamp.ts').write('one bulb');
  await desk.file('src/shade.ts').write('two bulbs');
  const { events } = await desk.run(
    ['/fleet make a lamp'],
    [
      { text: PLAN },
      { does: { text: 'Ready.' }, part: 'lamp' },
      { does: { text: 'Ready.' }, part: 'shade' },
      // Only somebody who reads both parts can see it.
      {
        sees: 'two bulbs',
        watch: 'note [lamp, shade]: Both have an own number of bulbs. Read it from one place.',
      },
      { does: { text: 'It gives the number.' }, part: 'lamp' },
      { does: { text: 'It reads the number.' }, part: 'shade' },
      { repeat: 'messages' },
    ],
  );

  const fleet = events.findLast((event) => event.type === 'fleet')?.fleet;
  // Each writer can change only its own files, so both get the note.
  expect(fleet?.findings).toMatchObject([
    { check: 'whole', part: 'lamp', state: 'sent' },
    { check: 'whole', part: 'shade', state: 'sent' },
  ]);
});

test('reads the tests against the request, and their writer repairs them', async () => {
  const desk = await createDesk();
  await desk.file('src/lamp.ts').write('one bulb');
  await desk.file('src/shade.ts').write('a shade');
  await desk.file('test/lamp.test.ts').write('it is a lamp');
  const { events } = await desk.run(
    ['/fleet make a lamp'],
    [
      { text: `${PLAN}\n## Part: tests\nFiles: test/lamp.test.ts\nTests the lamp.\n` },
      { does: { text: 'Ready.' }, part: 'lamp' },
      { does: { text: 'Ready.' }, part: 'shade' },
      { does: { text: 'Ready.' }, part: 'tests' },
      { sees: 'it is a lamp', watch: 'note [tests]: It never lights up.' },
      { does: { text: 'It lights up.' }, part: 'tests' },
      { repeat: 'messages' },
    ],
  );

  const fleet = events.findLast((event) => event.type === 'fleet')?.fleet;
  expect(fleet?.findings).toMatchObject([
    { check: 'whole', part: 'tests', state: 'sent', text: 'It never lights up.' },
  ]);
});

test('lets the lead decide when a writer does not agree with the strong reader', async () => {
  const desk = await createDesk();
  await desk.file('src/lamp.ts').write('one bulb');
  await desk.file('src/shade.ts').write('two bulbs');
  const { events } = await desk.run(
    ['/fleet make a lamp'],
    [
      { text: PLAN },
      { does: { text: 'Ready.' }, part: 'lamp' },
      { does: { text: 'Ready.' }, part: 'shade' },
      { sees: 'two bulbs', watch: 'note [shade]: It has one bulb too many.' },
      { does: { text: 'QUESTION: The plan wants two bulbs.' }, part: 'shade' },
      { text: '## To: shade\nTake one bulb.' },
      { does: { text: 'One bulb.' }, part: 'shade' },
      { text: 'The lamp is ready.' },
    ],
  );

  const fleets = events.filter((event) => event.type === 'fleet').map(({ fleet }) => fleet);
  expect(fleets.flatMap(({ parts }) => parts.map(({ problem }) => problem))).toContain(
    'The plan wants two bulbs.',
  );
  expect(fleets.at(-1)?.parts).toMatchObject([{ state: 'done' }, { state: 'done' }]);
});

test('a fleet has the ready checks of the flow too, also with one part', async () => {
  const desk = await createDesk();
  await desk.file('.udon/config.yaml').write(CHECKS);
  await desk.file('src/lamp.ts').write('anybody can switch it');
  await using screen = await desk.open([{ text: 'Nothing to do.' }]);
  await screen.waitFor('What should we make?');
  await screen.press('/fleet wait\r');
  await screen.waitFor(QUESTION);
  await screen.press('\u0012');
  await screen.waitFor('Nothing to do.');

  const { events } = await desk.run(
    ['/fleet make a lamp'],
    [
      { text: PLAN.slice(0, PLAN.indexOf('## Part: shade')) },
      { does: { text: 'Ready.' }, part: 'lamp' },
      { sees: 'anybody can', watch: 'note [lamp]: A stranger can switch the lamp.' },
      { does: { text: 'Only the owner can.' }, part: 'lamp' },
      { text: 'The lamp is safe.' },
    ],
  );

  const fleet = events.findLast((event) => event.type === 'fleet')?.fleet;
  expect(fleet?.findings).toMatchObject([
    { check: 'audit', part: 'lamp', state: 'sent', text: 'A stranger can switch the lamp.' },
  ]);
});

test('nobody checks for the project before a yes', async () => {
  const desk = await createDesk();
  await desk.file('.udon/config.yaml').write(CHECKS);
  await desk.file('src/lamp.ts').write('anybody can switch it');
  const { events } = await desk.run(
    ['/fleet make a lamp'],
    [
      { text: PLAN.slice(0, PLAN.indexOf('## Part: shade')) },
      { does: { text: 'Ready.' }, part: 'lamp' },
      { sees: 'anybody can', watch: 'note [lamp]: A stranger can switch the lamp.' },
      { text: 'The lamp is ready.' },
    ],
  );

  const fleet = events.findLast((event) => event.type === 'fleet')?.fleet;
  expect(fleet?.findings).toStrictEqual([]);
});
