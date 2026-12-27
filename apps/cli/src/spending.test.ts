import { expect, setDefaultTimeout, test } from 'bun:test';
import path from 'node:path';

import type { FakeStep } from '@udon/model-fake';

import { createDesk } from './desk.fixture.ts';
import type { Desk } from './desk.fixture.ts';
import type { UdonScreen } from './terminal.fixture.ts';

// Each test runs the real command, also on a busy computer.
setDefaultTimeout(120_000);

const ENTER = '\r';
const ESCAPE = '\u001B';
const CTRL_O = '\u000F';
const CONTROL_R = '\u0012';
const QUESTION = 'Your limit is reached. Go on?';
/** Each token of its answers costs a dollar. */
const COSTLY = 'fake/costly';

function write(name: string, week?: number): FakeStep {
  return {
    args: { content: 'here', path: name },
    tool: 'write',
    ...(week !== undefined && { week }),
  };
}

test('asks before the next step at the limit, and goes on after a yes', async () => {
  const desk = await createDesk();
  await using screen = await work(desk, 'dollars: 1', [write('new.txt'), { text: 'All done.' }]);
  const shown = await screen.waitFor(QUESTION);
  const before = await desk.file('new.txt').exists();

  await screen.press(CONTROL_R);
  await screen.waitFor('All done.');

  expect(shown).toContain('your limit is $1.');
  expect(before).toBe(false);
  await expect(desk.file('new.txt').exists()).resolves.toBe(true);
});

test('stops the work after a no, and says why', async () => {
  const desk = await createDesk();
  await using screen = await work(desk, 'dollars: 1', [write('new.txt'), { text: 'Never said.' }]);
  await screen.waitFor(QUESTION);

  await screen.press(ESCAPE);

  await expect(screen.waitFor('So the work stopped.')).resolves.not.toContain('Never said.');
  await expect(desk.file('new.txt').exists()).resolves.toBe(false);
});

test('asks once about the week of a subscription', async () => {
  const desk = await createDesk();
  await using screen = await work(desk, 'week: 80', [
    write('one.txt', 85),
    write('two.txt', 86),
    { text: 'All done.' },
  ]);
  await expect(screen.waitFor(QUESTION)).resolves.toContain('85 % of the week');

  await screen.press(CONTROL_R);
  await screen.waitFor('All done.');

  await expect(desk.file('two.txt').exists()).resolves.toBe(true);
});

test('stops at the limit when nobody can answer', async () => {
  const desk = await createDesk();
  await limit(desk, 'dollars: 1');
  const { events } = await desk.run(
    ['run', '--model', COSTLY, 'do it'],
    [write('new.txt'), { text: 'Never said.' }],
  );

  const end = events.findLast((event) => event.type === 'turn_ended');
  expect(end?.outcome).toBe('failed');
  expect(end?.reason).toContain('your limit is $1.');
  await expect(desk.file('new.txt').exists()).resolves.toBe(false);
});

test('waits for an answer from the list when the developer is not there', async () => {
  const desk = await createDesk();
  await limit(desk, 'dollars: 1');
  await using list = await desk.open([write('new.txt'), { text: 'All done.' }], ['agents'], {
    UDON_MODEL: COSTLY,
  });
  await list.waitFor('no agents yet');
  await list.press(`do it${ENTER}`);
  await list.waitFor('It asks: This session used');
  await list.press(CTRL_O);
  await list.waitFor(QUESTION);
  await list.press(CONTROL_R);

  await expect(list.waitFor('All done.')).resolves.toContain('1 ready');
});

test('counts what the writers of a fleet use', async () => {
  const desk = await createDesk();
  await limit(desk, 'dollars: 60');
  const plan = '## Contract\nA lamp.\n\n## Part: lamp\nFiles: src/lamp.ts\nMakes it.\n';
  const { events } = await desk.run(
    ['run', '--model', COSTLY, '/fleet make a lamp'],
    [
      { text: plan },
      { does: { text: 'A long report. '.repeat(40) }, part: 'lamp' },
      write('after.txt'),
      { text: 'Never said.' },
    ],
  );

  expect(events.findLast((event) => event.type === 'turn_ended')).toMatchObject({
    outcome: 'failed',
  });
  await expect(desk.file('after.txt').exists()).resolves.toBe(false);
});

async function limit(desk: Desk, text: string): Promise<void> {
  await Bun.write(path.join(desk.home, 'config.yaml'), `spending: { ${text} }\n`);
}

/** Gives the agent one request in a session with this limit. */
async function work(desk: Desk, text: string, answers: readonly FakeStep[]): Promise<UdonScreen> {
  await limit(desk, text);
  const screen = await desk.open(answers, [], { UDON_MODEL: COSTLY });
  await screen.waitFor('What should we make?');
  await screen.press(`do it${ENTER}`);
  return screen;
}
