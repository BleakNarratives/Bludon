import { expect, setDefaultTimeout, test } from 'bun:test';

import { createDesk } from './desk.fixture.ts';
import { startFlow } from './flow.fixture.ts';

// Each test runs the real command in a terminal, also on a busy computer.
setDefaultTimeout(120_000);

const CONTROL_G = '\u0007';
const CHECKED = `jobs:
  build:
  review:
    needs: build
    sends-back: build
`;

test('sends the work back until the check finds nothing', async () => {
  const desk = await createDesk();
  await using screen = await startFlow(
    desk,
    [
      { text: 'Built it.' },
      { args: { problems: ['lamp.ts:3 never turns on'] }, tool: 'verdict' },
      { text: 'It is broken.' },
      { repeat: 'messages' },
      { args: { notes: 2, problems: [] }, tool: 'verdict' },
      { text: 'Now it works.' },
    ],
    CHECKED,
  );
  const shown = await screen.waitFor('All jobs are done.');

  expect(shown).toContain('This is round 2 of your job.');
  // The agent that built it hears what is wrong.
  expect(shown).toMatch(/<problems_from_review\S*>\s+- lamp\.ts:3 never turns on/u);
  expect(shown).toContain('Found no problem. 2 notes in the report.');
  expect(shown).not.toContain('still there');
});

test('asks the developer when the check still finds problems after three rounds', async () => {
  const desk = await createDesk();
  const round = [
    { text: 'Built it.' },
    { args: { problems: ['It never turns on.'] }, tool: 'verdict' },
    { text: 'It is broken.' },
  ];
  await using screen = await startFlow(desk, [...round, ...round, ...round], CHECKED);
  const waiting = await screen.waitFor('"review" still finds problems.');
  await screen.waitUntilGone('esc stops');
  await screen.press(CONTROL_G);
  const ended = await screen.waitFor('All jobs are done.');

  expect(waiting).toContain('job 2 of 2 · round 3');
  expect(ended).toContain('The problems of the last check are still there.');
});

test('shows the verdict again and goes on with the second round after a restart', async () => {
  const desk = await createDesk();
  {
    await using screen = await startFlow(
      desk,
      [
        { text: 'Built it.' },
        { args: { problems: ['It never turns on.'] }, tool: 'verdict' },
        { text: 'It is broken.' },
        { args: { command: 'sleep 60' }, tool: 'bash' },
      ],
      CHECKED,
    );
    await screen.waitFor('sleep 60');
    await screen.press('\u001B');
    await screen.waitFor('"build" stopped before its end.');
    await screen.press('/exit\r');
    await screen.exited;
  }

  await using screen = await desk.open(
    [{ text: 'Fixed it.' }, { args: { problems: [] }, tool: 'verdict' }, { text: 'Now it works.' }],
    ['--continue'],
  );
  const before = await screen.waitFor('"build" stopped before its end.');
  await screen.press(CONTROL_G);
  const after = await screen.waitFor('All jobs are done.');

  expect(before).toContain('- It never turns on.');
  // The history tells the request of the developer once.
  expect(before.split('/flow add a lamp')).toHaveLength(2);
  expect(after).toContain('Now it works.');
});

test('asks once for a verdict, and never takes silence for a yes', async () => {
  const desk = await createDesk();
  await using screen = await startFlow(
    desk,
    [{ text: 'Built it.' }, { text: 'Looks fine.' }, { text: 'Really.' }],
    CHECKED,
  );
  const shown = await screen.waitFor('"review" stopped before its end.');

  expect(shown).toContain('"review" did not say if the work is good.');
  expect(shown).toContain('Really.');
});

test('checks the work with the ready instructions, after all the work', async () => {
  const desk = await createDesk();
  await using screen = await startFlow(
    desk,
    [
      { text: 'Built it.' },
      { text: 'Painted it.' },
      { args: { problems: ['lamp.ts:3 never turns on'] }, tool: 'verdict' },
      { text: 'It is broken.' },
      { text: 'Repaired it.' },
      { args: { problems: [] }, tool: 'verdict' },
      { text: 'Now it works.' },
      { args: { problems: [] }, tool: 'verdict' },
      { repeat: 'messages' },
    ],
    `jobs:
  paint:
    needs: build
  build:
  review:
    use: code-review
  audit:
    use: security-audit
    do: Every customer is a tenant.
`,
  );
  await screen.waitFor('All jobs are done.');
  // The instructions are long.
  screen.resize(300);
  const shown = await screen.waitFor('Audit the change as a security engineer.');

  expect(shown).toMatch(/build .* paint .* review .* audit/u);
  expect(shown).toContain('Every customer is a tenant.');
  expect(shown).toContain('the work goes back to "paint"');
});
