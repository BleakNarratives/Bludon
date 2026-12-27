import { expect, setDefaultTimeout, test } from 'bun:test';

import type { Decision, UdonEvent } from '@udon/events';

import { createDesk } from './desk.fixture.ts';

// Each test runs the real command, also on a busy computer.
setDefaultTimeout(120_000);

const ENTER = '\r';
const RIGHT = '\u001B[C';
const PLAN = `## Contract
A bowl has a price.

## Part: menu
Files: src/menu.ts
Makes the menu.

## Part: hours
Files: src/hours.ts
Makes the hours.
`;
const PRICES = `
## Decision: Prices are in euros
Way: euros, 7 to 13
Instead: yen; ask first
Why: The developer said that they want euros.
Files: src/menu.ts
`;

function readDecisions(events: readonly UdonEvent[]): readonly Decision[] {
  return events.findLast((event) => event.type === 'decisions')?.decisions ?? [];
}

test('shows what the lead chose in its plan as a guess, also when it says that the developer wants it', async () => {
  const desk = await createDesk();
  const { events } = await desk.run(
    ['/fleet make a noodle shop'],
    [
      { text: PLAN + PRICES },
      { does: { text: 'Ready.' }, part: 'menu' },
      { does: { text: 'Ready.' }, part: 'hours' },
      { text: 'The shop is there.' },
    ],
  );

  expect(readDecisions(events)).toMatchObject([
    {
      basis: 'guess',
      files: ['src/menu.ts'],
      state: 'open',
      title: 'Prices are in euros',
      ways: ['euros, 7 to 13', 'yen', 'ask first'],
    },
  ]);
});

test('brings the choice of a writer to the lead, also when the writer worked again after it', async () => {
  const desk = await createDesk();
  await desk.file('src/menu.ts').write('a menu');
  await desk.file('src/hours.ts').write('open at noon');
  const { text } = await desk.run(
    ['/fleet make a noodle shop'],
    [
      { text: PLAN },
      { does: { text: 'Ready.' }, part: 'menu' },
      { does: { text: 'Ready.\nCHOSE: closed on Monday, or open each day' }, part: 'hours' },
      { sees: 'open at noon', watch: 'note [hours]: It never closes.' },
      { does: { text: 'It closes now.' }, part: 'hours' },
      { repeat: 'messages' },
    ],
  );

  expect(text).toMatch(/It closes now\.\s+CHOSE: closed on Monday, or open each day/u);
});

test('keeps a decision once when it comes again, with the last word about it', async () => {
  const desk = await createDesk();
  const { events } = await desk.run(
    ['/fleet make a noodle shop'],
    [
      { text: PLAN + PRICES },
      { does: { text: 'QUESTION: Which currency?' }, part: 'menu' },
      { does: { text: 'Ready.' }, part: 'hours' },
      {
        text: '## To: menu\nYen.\n\n## Decision: **Prices are in Euros.**\nWay: yen\nInstead: euros\nWhy: It is udon.\n',
      },
      { does: { text: 'Ready.' }, part: 'menu' },
      {
        text: '## Decision: Prices are in euros\nWay: Yen\nInstead: euros\n\n## Ready\nAll is there.',
      },
    ],
  );

  expect(readDecisions(events)).toMatchObject([{ id: 'D1', ways: ['yen', 'euros'] }]);
});

test('changes a decision of the plan after the fleet has ended', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([
    { text: PLAN + PRICES },
    {
      does: { args: { content: 'euros\n', path: 'src/menu.ts' }, tool: 'write' },
      part: 'menu',
    },
    { does: { text: 'Ready.' }, part: 'menu' },
    { does: { text: 'Ready.' }, part: 'hours' },
    { text: 'The shop is there.' },
    { second: { args: { command: 'echo yen > src/menu.ts' }, tool: 'bash' } },
    { second: { text: 'Changed.' } },
  ]);
  await screen.waitFor('What should we make?');
  await screen.press(`/fleet make a noodle shop${ENTER}`);
  await screen.waitFor('2 ready');
  await screen.press('\u001B');
  await screen.waitFor('The shop is there.');
  await screen.press(`/decisions${ENTER}`);
  await screen.waitFor('esc back');

  await screen.press(RIGHT);
  await screen.press(ENTER);

  await expect(screen.waitFor('your way: yen')).resolves.toContain('src/menu.ts');
  await expect(desk.file('src/menu.ts').text()).resolves.toBe('yen\n');
});
