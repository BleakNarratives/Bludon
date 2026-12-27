import { expect, setDefaultTimeout, test } from 'bun:test';
import path from 'node:path';

import { linkPrograms } from './containers.fixture.ts';
import { createDesk } from './desk.fixture.ts';

// Each test runs the real command, also on a busy computer.
setDefaultTimeout(120_000);

const ENTER = '\r';
const ESC = '\u001B';
const DOWN = '\u001B[B';
const UP = '\u001B[A';
const BEFORE_TOPPINGS = [
  'Pour it in',
  'how it looks',
  'Drop them in',
  'one agent or a fleet',
  'Udon decides',
];
const SPICE = 'what matters to you';
const FILE = '.udon/config.yaml';
/** The tests of the session turn the first start off. */
const FIRST_START = { UDON_SETUP: undefined };

test('enter alone sets up a new project and leads to the first message', async () => {
  const desk = await createDesk();
  await desk.file('package.json').write('{ "scripts": { "test": "bun test" } }');
  await desk.file('bun.lock').write('{}');
  await using screen = await desk.open([], [], FIRST_START);

  await expect(screen.waitFor('Pour it in')).resolves.toContain('bun run test');
  await screen.press(ENTER);
  await screen.waitFor('how it looks');
  await screen.press(ENTER);
  await expect(screen.waitFor('Drop them in')).resolves.toContain('fake/scripted');
  await screen.press(ENTER);
  for (const step of ['one agent or a fleet', 'Udon decides', 'Sprinkle them on', SPICE]) {
    await screen.waitFor(step);
    await screen.press(ENTER);
  }
  await expect(screen.waitFor('Light the fire')).resolves.toContain(FILE);
  await screen.press(ENTER);
  await screen.waitFor('What should we make?');

  await expect(desk.file(FILE).exists()).resolves.toBe(true);
  await expect(Bun.file(path.join(desk.home, 'config.yaml')).text()).resolves.toContain(
    'hard: fake/scripted',
  );
});

test('a key ends the show before its end', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([], ['init']);

  for (const step of [...BEFORE_TOPPINGS, 'Sprinkle them on', SPICE, 'Light the fire']) {
    await screen.waitFor(step);
    await screen.press(ENTER);
  }
  await screen.waitFor('The fire is on');
  const start = performance.now();
  await screen.press(' ');
  await screen.waitFor('What should we make?');

  expect(performance.now() - start).toBeLessThan(3000);
});

test('esc opens the chat and writes nothing, so the next start asks again', async () => {
  const desk = await createDesk();
  await using first = await desk.open([], [], FIRST_START);
  await first.waitFor('Pour it in');
  await first.press(ESC);
  await first.waitFor('What should we make?');

  await using second = await desk.open([], [], FIRST_START);
  await second.waitFor('Pour it in');

  await expect(desk.file(FILE).exists()).resolves.toBe(false);
});

test('a teammate chooses only the personal part', async () => {
  const desk = await createDesk();
  await desk.file(FILE).write('# Ours\n');
  await using screen = await desk.open([], [], { ...FIRST_START, UDON_MODEL: undefined });

  const first = await screen.waitFor('how it looks');
  await screen.press(ENTER);
  const second = await screen.waitFor('your models');

  expect(first + second).not.toContain('broth');
});

test('a project with a config and a model opens the chat at once', async () => {
  const desk = await createDesk();
  await desk.file(FILE).write('# Ours\n');
  await using screen = await desk.open([], [], FIRST_START);

  await expect(screen.waitFor('What should we make?')).resolves.not.toContain('your models');
});

test('keeps what the developer wrote into both files', async () => {
  const desk = await createDesk();
  const personal = Bun.file(path.join(desk.home, 'config.yaml'));
  await personal.write('# Mine\nside-notes: false # too loud\nmodels:\n  best: fake/other\n');
  await desk.file(FILE).write('# Ours\n');

  const { exitCode } = await desk.tell(['init', '--yes'], '');

  expect(exitCode).toBe(0);
  await expect(desk.file(FILE).text()).resolves.toBe('# Ours\n');
  const text = await personal.text();
  expect(text).toStartWith('# Mine\nside-notes: false # too loud\nmodels:\n  best: fake/other\n');
  expect(text).toContain('hard: fake/scripted');
});

test('the toppings go into the files of the developer and of the team', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([], ['init']);
  for (const step of BEFORE_TOPPINGS) {
    await screen.waitFor(step);
    await screen.press(ENTER);
  }

  const first = await screen.waitFor('Sprinkle them on');
  // From the last question up: the security audit, the review, and then the side notes.
  await screen.press(`${UP}${UP}${ENTER}`);
  await screen.waitFor('Code review on');
  await screen.press(`${UP}${ENTER}`);
  await screen.waitFor('Side notes  off');
  await screen.press(`${UP.repeat(10)}${ENTER}`);
  await screen.waitFor(SPICE);
  await screen.press(ENTER);
  await screen.waitFor('Light the fire');
  await screen.press(ENTER);
  await screen.waitFor('The fire is on');

  expect(first).toMatch(/Computer +none/u);
  await expect(desk.file(FILE).text()).resolves.toContain('use: code-review');
  await expect(Bun.file(path.join(desk.home, 'config.yaml')).text()).resolves.toMatch(
    /computer: none[^]*side-notes: false/u,
  );
});

test('a missing program is installed only after a yes', async () => {
  const desk = await createDesk(undefined, await linkPrograms('git'));
  await using screen = await desk.open([], ['init']);
  for (const step of BEFORE_TOPPINGS) {
    await screen.waitFor(step);
    await screen.press(ENTER);
  }
  await screen.waitFor('Sprinkle them on');

  await screen.press(`${DOWN}${DOWN}${ENTER}`);
  await screen.waitFor('Udon can install it');
  await screen.press(`${DOWN}${ENTER}`);
  const asked = await screen.waitFor('Install agent-browser?');
  await screen.press(ESC);
  await screen.waitFor('Udon can install it');

  expect(asked).toContain('agent-browser install');
  await expect(Bun.file(path.join(desk.home, 'tools', 'package.json')).exists()).resolves.toBe(
    false,
  );
});

test('computer use shows its choices, also when there are only two', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([], ['init']);
  for (const step of BEFORE_TOPPINGS) {
    await screen.waitFor(step);
    await screen.press(ENTER);
  }
  await screen.waitFor('Sprinkle them on');

  await screen.press(`${DOWN.repeat(3)}${ENTER}`);

  await expect(screen.waitFor('The agent stays out')).resolves.toContain('Cua Driver');
});

test('a project with a config gets a review without a change of its other text', async () => {
  const desk = await createDesk();
  const own = '# Ours\njobs:\n  # The work\n  cook:\n    do: Cook it.\n';
  await desk.file(FILE).write(own);
  await using screen = await desk.open([], ['init']);
  for (const step of BEFORE_TOPPINGS) {
    await screen.waitFor(step);
    await screen.press(ENTER);
  }
  await screen.waitFor('Sprinkle them on');

  await screen.press(`${UP}${UP}${ENTER}`);
  await screen.waitFor('Code review on');
  await screen.press(`${DOWN}${DOWN}${ENTER}`);
  await screen.waitFor(SPICE);
  await screen.press(ENTER);
  await screen.waitFor('Light the fire');
  await screen.press(ENTER);
  await screen.waitFor('The fire is on');

  await expect(desk.file(FILE).text()).resolves.toBe(
    `${own}  code-review:\n    use: code-review\n`,
  );
});

test('memory can be off', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([], ['init']);
  for (const step of BEFORE_TOPPINGS) {
    await screen.waitFor(step);
    await screen.press(ENTER);
  }
  await screen.waitFor('Sprinkle them on');

  await screen.press(`${DOWN.repeat(6)}${ENTER}`);
  await screen.waitFor('asks first');
  await screen.press(`${DOWN.repeat(2)}${ENTER}`);
  await screen.waitFor('Memory      off');
  await screen.press(`${UP.repeat(6)}${ENTER}`);
  await screen.waitFor(SPICE);
  await screen.press(ENTER);
  await screen.waitFor('Light the fire');
  await screen.press(ENTER);
  await screen.waitFor('The fire is on');

  await expect(Bun.file(path.join(desk.home, 'config.yaml')).text()).resolves.toContain(
    'memory: none',
  );
});

test('the developer chooses who starts a fleet in a step of its own', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([], ['init']);
  for (const step of ['Pour it in', 'how it looks', 'Drop them in']) {
    await screen.waitFor(step);
    await screen.press(ENTER);
  }

  await screen.waitFor('one agent or a fleet');
  await screen.press(`${DOWN}${DOWN}${ENTER}`);
  for (const step of ['Udon decides', 'Sprinkle them on', SPICE, 'Light the fire']) {
    await screen.waitFor(step);
    await screen.press(ENTER);
  }
  await screen.waitFor('The fire is on');

  await expect(Bun.file(path.join(desk.home, 'config.yaml')).text()).resolves.toContain(
    'start-fleet: none',
  );
});

test('the whole screen tries a theme on, and esc takes it off', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([], ['init']);
  await screen.waitFor('Pour it in');
  await screen.press(ENTER);
  await screen.waitFor('Kanagawa Wave');
  const before = screen.readGround();

  await screen.press('rose pine dawn');
  await screen.waitUntilGone('Kanagawa Wave');
  const tried = screen.readGround();
  await screen.press(ESC);
  await screen.waitFor('Pour it in');

  expect(tried).not.toBe(before);
  expect(screen.readGround()).toBe(before);
});

test('the next session has the theme of the wizard', async () => {
  const desk = await createDesk();
  let kept: string;
  {
    await using screen = await desk.open([], ['init']);
    await screen.waitFor('Pour it in');
    await screen.press(ENTER);
    await screen.waitFor('Kanagawa Wave');
    await screen.press('rose pine dawn');
    await screen.waitUntilGone('Kanagawa Wave');
    kept = screen.readGround();
    await screen.press(ENTER);
    for (const step of [...BEFORE_TOPPINGS.slice(2), 'Sprinkle them on', SPICE, 'Light the fire']) {
      await screen.waitFor(step);
      await screen.press(ENTER);
    }
    await screen.waitFor('The fire is on');
  }

  await using next = await desk.open([]);
  await next.waitFor('What should we make?');

  expect(next.readGround()).toBe(kept);
});
