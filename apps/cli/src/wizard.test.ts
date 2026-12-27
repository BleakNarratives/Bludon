import { expect, setDefaultTimeout, test } from 'bun:test';
import path from 'node:path';

import { createDesk } from './desk.fixture.ts';

// Each test runs the real command, also on a busy computer.
setDefaultTimeout(120_000);

const ENTER = '\r';
const ESC = '\u001B';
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
  await expect(screen.waitFor('Drop them in')).resolves.toContain('fake/scripted');
  await screen.press(ENTER);
  await screen.waitFor('Udon decides');
  await screen.press(ENTER);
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

  for (const step of ['Pour it in', 'Drop them in', 'Udon decides', 'Light the fire']) {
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

  await expect(screen.waitFor('your models')).resolves.not.toContain('broth');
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
