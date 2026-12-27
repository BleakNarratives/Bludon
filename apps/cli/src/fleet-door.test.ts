import { expect, setDefaultTimeout, test } from 'bun:test';
import path from 'node:path';

import type { UdonEvent } from '@udon/events';
import type { FakeStep } from '@udon/model-fake';

import { createDesk } from './desk.fixture.ts';
import type { Desk } from './desk.fixture.ts';
import { startFlow } from './flow.fixture.ts';

// Each test runs the real command, also on a busy computer.
setDefaultTimeout(120_000);

const ENTER = '\r';
const REQUEST = 'Build a shop for lamps.';
const RESULTS = { repeat: 'results' } as const;
const PLAN = '## Contract\nA lamp has a color.\n\n## Part: lamp\nFiles: src/lamp.ts\nMakes it.\n';
const WRITER: readonly FakeStep[] = [
  {
    does: { args: { content: 'lamp', path: 'src/lamp.ts' }, tool: 'write' },
    part: 'lamp',
  },
  { does: { text: 'The lamp is there.' }, part: 'lamp' },
];

function start(args: Record<string, boolean | string> = {}): FakeStep {
  return { args, tool: 'start_fleet' };
}

async function choose(way: string): Promise<Desk> {
  const desk = await createDesk();
  await Bun.write(path.join(desk.home, 'config.yaml'), `start-fleet: ${way}\n`);
  return desk;
}

function readRequest(events: readonly UdonEvent[]): string | undefined {
  return events.find((event) => event.type === 'fleet')?.fleet.request;
}

/** What the agents of a fleet say. */
function readWords(events: readonly UdonEvent[]): string {
  return events
    .flatMap((event) =>
      event.type === 'part_news' && event.news.kind === 'message' ? [event.news.text] : [],
    )
    .join('\n');
}

test('the agent starts a fleet by itself, with the words of the developer', async () => {
  const desk = await createDesk();

  const { events, exitCode } = await desk.run(
    ['run', REQUEST],
    [
      start({ context: 'Prices are in cents.' }),
      { text: PLAN },
      ...WRITER.slice(0, 1),
      { does: { repeat: 'messages' }, part: 'lamp' },
      { text: 'All there.' },
    ],
  );

  expect(exitCode).toBe(0);
  // The screen shows only what the developer wrote. The writers read also what the lead adds.
  expect(readRequest(events)).toBe(REQUEST);
  expect(readWords(events)).toContain('Prices are in cents.');
  await expect(desk.file('src/lamp.ts').text()).resolves.toBe('lamp');
});

test('a session that goes on shows no order that the developer did not write', async () => {
  const desk = await createDesk();
  await desk.run(['run', REQUEST], [start(), { text: PLAN }, ...WRITER, { text: 'All there.' }]);

  await using screen = await desk.open([], ['--continue']);
  const shown = await screen.waitFor('All there.');

  expect(shown).toContain(REQUEST);
  expect(shown).not.toContain('/fleet');
});

test('asks first when the developer wants that, and starts after the yes', async () => {
  const desk = await choose('ask');
  await using screen = await desk.open([
    // The agent cannot give the yes itself.
    start({ isAgreed: true }),
    { text: 'Should I start a fleet?' },
    start({ isAgreed: true }),
    { text: PLAN },
    ...WRITER,
    { text: 'All there.' },
  ]);
  await screen.waitFor('What should we make?');

  await screen.press(`${REQUEST}${ENTER}`);
  await screen.waitFor('Should I start a fleet?');
  const early = await desk.file('src/lamp.ts').exists();
  await screen.press(`yes please${ENTER}`);
  await screen.waitFor('All there.');

  expect(early).toBe(false);
  await expect(desk.file('src/lamp.ts').text()).resolves.toBe('lamp');
});

test('does the work alone when nobody can say yes', async () => {
  const desk = await choose('ask');

  const { events, text } = await desk.run(['run', REQUEST], [start(), RESULTS]);

  expect(text).toContain('nobody is there');
  expect(readRequest(events)).toBeUndefined();
});

test('only the developer starts a fleet when they want it so', async () => {
  const desk = await choose('none');

  const { text } = await desk.run(['run', REQUEST], [start(), RESULTS]);

  expect(text).toContain('start_fleet not found');
});

test('a job that waits for a yes does not end because its agent wants a fleet', async () => {
  const desk = await createDesk();
  await using screen = await startFlow(desk, [
    { text: 'This is the plan.' },
    start(),
    { text: 'I go on with the plan.' },
  ]);
  await screen.waitFor('This is the plan.');
  await screen.waitFor('What is next?');

  await screen.press(`make it larger${ENTER}`);
  const shown = await screen.waitFor('I go on with the plan.');

  expect(shown).not.toContain('Contract');
  await expect(desk.file('src/lamp.ts').exists()).resolves.toBe(false);
});
