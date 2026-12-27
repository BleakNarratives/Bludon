import { expect, setDefaultTimeout, test } from 'bun:test';
import { mkdir, symlink } from 'node:fs/promises';
import path from 'node:path';

import { createDesk } from './desk.fixture.ts';
import type { Desk } from './desk.fixture.ts';

// Each test runs the real command, also on a busy computer.
setDefaultTimeout(120_000);

const CONTROL_R = '\u0012';
const ENTER = '\r';
const ESCAPE = '\u001B';
const FILE = '.udon/config.yaml';
const JOBS = `# Ask Kim before you change this.
jobs:
  build: # the only one
    do: Do it.
`;
const RULES = {
  auto: false,
  checks: [{ lookFor: 'No password is in the code.', name: 'secrets' }],
  split: 'Each lamp is one part.',
};
const PROPOSAL = { args: RULES, tool: 'save_fleet_rules' };
const QUESTION = 'Write these rules into .udon/config.yaml?';

type Answers = Parameters<Desk['open']>[0];

async function propose(desk: Desk, answers: Answers): ReturnType<Desk['open']> {
  const screen = await desk.open([{ text: 'What hurts most?' }, PROPOSAL, ...answers]);
  await screen.waitFor('What should we make?');
  await screen.press(`/fleet setup${ENTER}`);
  await screen.waitFor('What hurts most?');
  await screen.waitFor('What is next?');
  await screen.press(`passwords${ENTER}`);
  await screen.waitFor(QUESTION);
  return screen;
}

test('writes the rules after a yes, and does not ask for them again', async () => {
  const desk = await createDesk();
  await using screen = await propose(desk, [{ text: 'They are saved.' }, { repeat: 'messages' }]);
  await screen.press(CONTROL_R);
  await screen.waitFor('They are saved.');
  await screen.waitFor('What is next?');
  await screen.press(`/fleet make a lamp${ENTER}`);

  // The lead gets the rules, and no question stands in the way.
  await screen.waitFor('Each lamp is one part.');
  await expect(desk.file(FILE).text()).resolves.toContain('secrets: No password is in the code.');
});

test('keeps the rest of the file, with its comments', async () => {
  const desk = await createDesk();
  await desk.file(FILE).write(JOBS);
  await using screen = await propose(desk, [{ text: 'They are saved.' }]);
  await screen.press(CONTROL_R);
  await screen.waitFor('They are saved.');

  const text = await desk.file(FILE).text();
  expect(text).toStartWith(JOBS);
  expect(text).toContain('split: Each lamp is one part.');
});

test('changes only its own part of the file', async () => {
  const desk = await createDesk();
  const old = 'fleet: # old\n  split: By folder.\n  checks:\n    names: Short names.\n';
  await desk.file(FILE).write(`# Top\n${old}\n${JOBS}`);
  await using screen = await propose(desk, [{ text: 'They are saved.' }]);
  await screen.press(CONTROL_R);
  await screen.waitFor('They are saved.');

  const text = await desk.file(FILE).text();
  expect(text).toStartWith('# Top\nfleet:\n  split: Each lamp is one part.');
  expect(text).toEndWith(JOBS);
  expect(text).not.toContain('Short names.');
});

test('writes nothing after a no, and tells the agent', async () => {
  const desk = await createDesk();
  await using screen = await propose(desk, [{ repeat: 'results' }]);
  await screen.press(ESCAPE);

  await screen.waitFor('Ask what they want to change.');
  await expect(desk.file(FILE).exists()).resolves.toBe(false);
});

test('does not allow the jobs of a project together with the rules', async () => {
  const desk = await createDesk();
  await desk.file(FILE).write(JOBS);
  await using screen = await propose(desk, [{ text: 'They are saved.' }]);
  await screen.press(CONTROL_R);
  await screen.waitFor('They are saved.');
  await screen.waitFor('What is next?');
  await screen.press(`/flow make a lamp${ENTER}`);

  await expect(screen.waitFor('Let these agents do the work?')).resolves.toContain('build');
});

test('does not follow a link in place of the file', async () => {
  const desk = await createDesk();
  const secret = path.join(desk.home, 'private.txt');
  await Bun.write(secret, 'the key of the house');
  await mkdir(path.join(desk.repo, '.udon'));
  await symlink(secret, path.join(desk.repo, FILE));

  await using screen = await desk.open([{ repeat: 'messages' }]);
  await screen.waitFor('What should we make?');
  await screen.press(`/fleet setup${ENTER}`);

  const shown = await screen.waitFor('.udon/config.yaml is a link');
  expect(shown).not.toContain('the key of the house');
});
