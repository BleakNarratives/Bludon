import { expect, setDefaultTimeout, test } from 'bun:test';
import { mkdtemp, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { createDesk } from './desk.fixture.ts';
import type { Desk } from './desk.fixture.ts';
import { startOnlineService } from './online-service.fixture.ts';
import type { UdonScreen } from './terminal.fixture.ts';

setDefaultTimeout(60_000);

const ENTER = '\r';
const DOWN = '\u001B[B';
const ESC = '\u001B';
const create = {
  args: { args: { title: 'buy noodles' }, call: 'mcp__tasks__create_task' },
  tool: 'tool_search',
} as const;
const BEFORE_SERVICES = [
  'Pour it in',
  'how it looks',
  'Drop them in',
  'one agent or a fleet',
  'Udon decides',
];
const RESULTS = { repeat: 'results' } as const;

/** Without the program that opens pages, no test opens the browser of the developer. */
async function createQuietDesk(): Promise<Desk> {
  const programs = await mkdtemp(path.join(tmpdir(), 'p-'));
  for (const name of ['git', 'bun', 'sh']) {
    await symlink(Bun.which(name) ?? name, path.join(programs, name));
  }
  return createDesk(undefined, programs);
}

/** The address is longer than a line of the panel, and the chat stands next to it. */
function readAddress(shown: string): string {
  const all = shown.split('\n');
  const left = Math.max(...all.map((line) => line.indexOf('http://localhost')));
  const lines = all.map((line) => line.slice(left).trim());
  const start = lines.findIndex((line) => line.startsWith('http://localhost'));
  return lines.slice(start, lines.indexOf('', start)).join('');
}

async function openServices(desk: Desk): Promise<UdonScreen> {
  const screen = await desk.open([create, RESULTS]);
  await screen.waitFor('What should we make?');
  await screen.press(`/mcp${ENTER}`);
  await screen.waitFor('Your own, with an address or a command');
  return screen;
}

/** Writes a service into the panel that Udon does not know. */
async function add(screen: UdonScreen, place: string): Promise<void> {
  await screen.press(ENTER);
  await screen.waitFor('A name for it');
  await screen.press(`tasks${ENTER}`);
  await screen.waitFor('Its address, or the command');
  await screen.press(`${place}${ENTER}`);
}

test('the developer signs in with the browser, and the agent uses the service', async () => {
  await using service = startOnlineService({ canRegister: true });
  const desk = await createQuietDesk();
  await using screen = await openServices(desk);

  await add(screen, service.url);
  const shown = await screen.waitFor('Waits for your browser');
  await fetch(readAddress(shown));
  await screen.waitFor('signed in');
  await screen.press(ESC);
  await screen.press(`go${ENTER}`);
  await screen.waitFor('used your services');

  expect(service.tasks).toStrictEqual(['buy noodles']);
  await expect(Bun.file(path.join(desk.home, 'config.yaml')).text()).resolves.toBe(
    `services:\n  tasks: ${service.url}\n`,
  );
});

test('a service that knows no way to sign in takes a token from a variable', async () => {
  await using service = startOnlineService({ canRegister: false });
  const desk = await createQuietDesk();
  await using screen = await openServices(desk);

  await add(screen, service.url);
  await screen.waitFor('The name of the variable');
  await screen.press(`TASKS_TOKEN${ENTER}`);
  await screen.waitFor('with a token');

  await expect(Bun.file(path.join(desk.home, 'config.yaml')).text()).resolves.toContain(
    '{TASKS_TOKEN}',
  );
});

test('the list finds a known service', async () => {
  const desk = await createQuietDesk();
  await using screen = await openServices(desk);

  await screen.press('sentry');

  // It is too far down to show without a search.
  await expect(screen.waitFor('Sentry: Search')).resolves.not.toContain('Notion:');
});

test('the developer adds a program, and takes it away again', async () => {
  const desk = await createQuietDesk();
  await using screen = await openServices(desk);

  await add(screen, 'some-server --list "my tasks"');
  await screen.waitFor('a program on this computer');
  const added = await Bun.file(path.join(desk.home, 'config.yaml')).text();
  await screen.press(ENTER);
  await screen.waitFor('the agent cannot use it any more');
  await screen.press(ENTER);
  await screen.waitUntilGone('a program on this computer');

  expect(added).toContain('- my tasks');
  await expect(Bun.file(path.join(desk.home, 'config.yaml')).text()).resolves.toBe('');
});

test('the wizard shows all services, and goes back to the toppings', async () => {
  const desk = await createQuietDesk();
  await using screen = await desk.open([], ['init']);
  for (const step of BEFORE_SERVICES) {
    await screen.waitFor(step);
    await screen.press(ENTER);
  }
  await screen.waitFor('Sprinkle them on');

  await screen.press(`${DOWN.repeat(4)}${ENTER}`);
  const shown = await screen.waitFor('Your own, with an address or a command');
  await screen.press(ESC);

  expect(shown).toContain('Notion');
  await expect(screen.waitFor('Sprinkle them on')).resolves.toContain('none yet');
});
