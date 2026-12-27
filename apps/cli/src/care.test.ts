import { expect, setDefaultTimeout, test } from 'bun:test';
import path from 'node:path';

import type { FakeStep } from '@udon/model-fake';

import { createDesk } from './desk.fixture.ts';
import type { Desk } from './desk.fixture.ts';

// Each test runs the real command, also on a busy computer.
setDefaultTimeout(120_000);

const ENTER = '\r';
const ESCAPE = '\u001B';
const CONTROL_R = '\u0012';
const FILE = '.udon/config.yaml';
/** The wizard before the step that asks for it. */
const STEPS = [
  'Pour it in',
  'how it looks',
  'Drop them in',
  'one agent or a fleet',
  'Udon decides',
  'Sprinkle them on',
];
const QUESTION = 'Watch for this from now on?';
const PROPOSAL: FakeStep = {
  args: {
    personal: [{ lookFor: 'A name says what a thing does.', name: 'names' }],
    team: [{ lookFor: 'Each query filters by the user.', name: 'own-data' }],
  },
  tool: 'save_cares',
};

function findPersonal(desk: Desk): Bun.BunFile {
  return Bun.file(path.join(desk.home, 'config.yaml'));
}

/** The developer says what matters to them, and the agent proposes a list. */
async function propose(desk: Desk, answers: readonly FakeStep[]): ReturnType<Desk['open']> {
  const screen = await desk.open([PROPOSAL, ...answers]);
  await screen.waitFor('What should we make?');
  await screen.press(`/care nobody sees the data of others${ENTER}`);
  await screen.waitFor(QUESTION);
  return screen;
}

test('writes each point where it belongs, after a yes', async () => {
  const desk = await createDesk();
  await desk.file(FILE).write('# Ask Kim first.\nmodels:\n    best:   "fake/other"\n');
  await findPersonal(desk).write('side-notes: false # too loud\n');
  await using screen = await propose(desk, [{ text: 'It is saved.' }]);

  await screen.press(CONTROL_R);
  await screen.waitFor('It is saved.');

  const team = await desk.file(FILE).text();
  const personal = await findPersonal(desk).text();
  expect(team).toStartWith('# Ask Kim first.\nmodels:\n    best:   "fake/other"\n');
  expect(team).toContain('own-data: Each query filters by the user.');
  expect(personal).toStartWith('side-notes: false # too loud\n');
  expect(personal).toContain('names: A name says what a thing does.');
});

test('writes nothing without a yes', async () => {
  const desk = await createDesk();
  await using screen = await propose(desk, [{ repeat: 'results' }]);

  await screen.press(ESCAPE);
  await screen.waitFor('did not say yes');

  await expect(desk.file(FILE).exists()).resolves.toBe(false);
  await expect(findPersonal(desk).exists()).resolves.toBe(false);
});

test('the agents watch for it at once, in the same session', async () => {
  const desk = await createDesk();
  await using screen = await propose(desk, [
    { text: 'It is saved.' },
    { args: { command: 'echo first' }, tool: 'bash' },
    { sees: 'echo first', watch: 'note: own-data: This query has no user.' },
    { args: { command: 'sleep 3' }, tool: 'bash' },
    { text: 'I add the user.' },
  ]);
  await screen.press(CONTROL_R);
  await screen.waitFor('Watching the work: you-care, team-cares');
  await screen.waitFor('What is next?');

  await screen.press(`list the lamps${ENTER}`);

  await expect(screen.waitFor('This query has no user.')).resolves.toContain('has a note');
});

test('a fleet checks the same points', async () => {
  const desk = await createDesk();
  await findPersonal(desk).write('cares:\n  names: A name says what a thing does.\n');
  const plan = '## Contract\nA lamp.\n\n## Part: lamp\nFiles: src/lamp.ts\nMakes it.\n';

  const { events } = await desk.run(
    ['/fleet make a lamp'],
    [{ text: plan }, { does: { text: 'Ready.' }, part: 'lamp' }, { text: 'All is there.' }],
  );

  const fleet = events.findLast((event) => event.type === 'fleet')?.fleet;
  expect(fleet?.checks.map(({ lookFor }) => lookFor).join('\n')).toContain(
    'names: A name says what a thing does.',
  );
});

test('a session that goes on shows only the words of the developer', async () => {
  const desk = await createDesk();
  await desk.run(['run', '/care short names'], [{ text: 'I propose one point.' }]);

  await using screen = await desk.open([], ['--continue']);
  const shown = await screen.waitFor('I propose one point.');

  expect(shown).toContain('/care short names');
  expect(shown).not.toContain('Look at the project first');
});

test('the words from the wizard are the first message', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([{ text: 'I propose two points.' }], ['init']);
  for (const step of STEPS) {
    await screen.waitFor(step);
    await screen.press(ENTER);
  }
  await screen.waitFor('what matters to you');
  await screen.press(`no secret in a log${ENTER}`);
  await screen.waitFor('Light the fire');
  await screen.press(ENTER);

  const shown = await screen.waitFor('I propose two points.');

  expect(shown).toContain('/care no secret in a log');
});

test('asks again when the file has jobs that nobody allowed', async () => {
  const desk = await createDesk();
  await desk.file(FILE).write('jobs:\n  build:\n    do: Do it.\n');
  await using screen = await propose(desk, []);

  await screen.press(CONTROL_R);
  const shown = await screen.waitFor('Let these agents watch the work?');

  expect(shown).toContain('do: Do it.');
});

test('the question shows what goes away and which model reads', async () => {
  const desk = await createDesk();
  await findPersonal(desk).write('cares:\n  old-point: No long names.\n');
  const args = {
    personal: [],
    team: [{ lookFor: 'Each query filters by the user.', model: 'fake/other', name: 'own-data' }],
  };
  await using screen = await desk.open([{ args, tool: 'save_cares' }]);
  await screen.waitFor('What should we make?');
  await screen.press(`/care no word about names${ENTER}`);

  const shown = await screen.waitFor(QUESTION);

  expect(shown).toContain('old-point');
  expect(shown).toContain('own-data (model: fake/other)');
});

test('refuses a personal point with a model that nobody named', async () => {
  const desk = await createDesk();
  const args = { personal: [{ lookFor: 'Short.', model: 'typo', name: 'short' }], team: [] };
  await using screen = await desk.open([{ args, tool: 'save_cares' }, { repeat: 'results' }]);
  await screen.waitFor('What should we make?');

  await screen.press(`/care short code${ENTER}`);
  await screen.waitFor('there is no model with the name');

  await expect(findPersonal(desk).exists()).resolves.toBe(false);
});

test('asks again when agents that the developer allowed went out of the file', async () => {
  const desk = await createDesk();
  const jobs = 'jobs:\n  build:\n  guard:\n    watch: build\n    look-for: Secrets.\n';
  await desk.file(FILE).write(jobs);
  await using screen = await desk.open([{ text: 'Hello.' }, PROPOSAL]);
  await screen.waitFor('What should we make?');
  await screen.press(`hi${ENTER}`);
  await screen.waitFor('Let these agents watch the work?');
  await screen.press(CONTROL_R);
  await screen.waitFor('What is next?');
  await desk.file(FILE).write('# empty\n');
  await screen.press(`/care nobody sees the data of others${ENTER}`);
  await screen.waitFor(QUESTION);

  await screen.press(CONTROL_R);

  await expect(screen.waitFor('The watching agents changed.')).resolves.toContain('guard');
});
