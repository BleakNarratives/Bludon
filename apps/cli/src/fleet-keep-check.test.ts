import { expect, setDefaultTimeout, test } from 'bun:test';

import type { FakeStep } from '@udon/model-fake';

import { createDesk } from './desk.fixture.ts';
import type { Desk } from './desk.fixture.ts';

// Each test runs the real command, also on a busy computer.
setDefaultTimeout(120_000);

const CONTROL_R = '\u0012';
const ENTER = '\r';
const ESCAPE = '\u001B';
const FILE = '.udon/config.yaml';
const QUESTION = 'Use the check "colors" in each fleet?';
const PLAN = `## Check: colors
Parts: lamp
Each color is a warm one.

## Part: lamp
Files: src/lamp.ts
Makes the lamp.
`;
/** A fleet in which the lead gives a finding of its own check to the writer. */
const FLEET: readonly FakeStep[] = [
  { text: PLAN },
  { does: { args: { content: 'cold blue', path: 'src/lamp.ts' }, tool: 'write' }, part: 'lamp' },
  { does: { text: 'Ready.' }, part: 'lamp' },
  { asks: 'warm one', sees: 'cold blue', watch: 'note: Blue is cold.' },
  { text: '## To: lamp\nFindings: 1\n' },
  { does: { text: 'Ready again.' }, part: 'lamp' },
  { text: 'All is there.' },
  { text: 'All is there.' },
];

async function finishFleet(desk: Desk, after: readonly FakeStep[]): ReturnType<Desk['open']> {
  const screen = await desk.open([...FLEET, ...after]);
  await screen.waitFor('What should we make?');
  await screen.press(`/fleet make a lamp${ENTER}`);
  return screen;
}

test('writes a check that helped into the file after a yes, and keeps the rest', async () => {
  const desk = await createDesk();
  const rules = `# Ask Kim.
jobs:
  build: # the only one
    do: Do it.
fleet:
  # Our own words.
  split: Each lamp is one part.
`;
  await desk.file(FILE).write(rules);
  await using screen = await finishFleet(desk, []);
  await screen.waitFor('Work by the rules of this project?');
  await screen.press(CONTROL_R);
  await expect(screen.waitFor(QUESTION)).resolves.toContain('Blue is cold.');
  await screen.press(CONTROL_R);
  await screen.waitFor('What is next?');

  await expect(desk.file(FILE).text()).resolves.toBe(
    `${rules}  checks:\n    colors: Each color is a warm one.\n`,
  );
});

test('does not ask about a check again after a no, also in a new session', async () => {
  const desk = await createDesk();
  const first = await finishFleet(desk, []);
  await first.waitFor(QUESTION);
  await first.waitFor('esc never asks again');
  await first.press(ESCAPE);
  await first.waitFor('What is next?');
  await first.press(`/exit${ENTER}`);
  await first.exited;

  await using screen = await finishFleet(desk, [{ text: 'All is there.' }]);
  await screen.waitFor('What is next?');
  await screen.press(`hello${ENTER}`);

  // An open question would take the message, and nobody would answer it.
  await expect(screen.waitFor('All is there.', 2)).resolves.not.toContain(QUESTION);
  await expect(desk.file(FILE).exists()).resolves.toBe(false);
});

test('does not ask about a check whose findings the lead dropped', async () => {
  const desk = await createDesk();
  const dropped = FLEET.slice(0, 4);
  await using screen = await desk.open([...dropped, { text: 'Blue is right.' }, { text: 'Hi.' }]);
  await screen.waitFor('What should we make?');
  await screen.press(`/fleet make a lamp${ENTER}`);
  await screen.waitFor('What is next?');
  await screen.press(`hello${ENTER}`);

  await expect(screen.waitFor('Hi.')).resolves.not.toContain(QUESTION);
});
