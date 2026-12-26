import { expect, setDefaultTimeout, test } from 'bun:test';
import { mkdir, symlink } from 'node:fs/promises';
import path from 'node:path';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { z } from 'zod';

import { createDesk } from './desk.fixture.ts';
import type { Desk } from './desk.fixture.ts';
import type { UdonScreen } from './terminal.fixture.ts';

// Each test runs the real command, also on a busy computer.
setDefaultTimeout(120_000);

const ENTER = '\r';
const UDON = Bun.fileURLToPath(new URL('main.ts', import.meta.url));
const SIGNATURE = 'An agent that uses this screen wrote this';
const JOBS = `jobs:
  build:
  security:
    watch: build
    look-for: No command deletes data.
`;
const answer = z.object({
  content: z.array(z.object({ text: z.string() })),
  isError: z.boolean().optional(),
});

interface Agent extends AsyncDisposable {
  /** Gives the text of the answer, also when it is an error. */
  readonly call: (name: string, args?: Record<string, unknown>) => Promise<string>;
}

/** Another agent of the developer, with the screen of Udon as its tools. */
async function startAgent(desk: Desk, env: Record<string, string> = {}): Promise<Agent> {
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(
    new StdioClientTransport({
      args: [UDON, 'screen'],
      command: process.execPath,
      env: {
        PATH: Bun.env['PATH'] ?? '',
        TMPDIR: Bun.env['TMPDIR'] ?? '',
        UDON_HOME: desk.home,
        ...env,
      },
    }),
  );
  return {
    call: async (name, args = {}) => {
      const { content } = answer.parse(await client.callTool({ arguments: args, name }));
      return content.map(({ text }) => text).join('\n');
    },
    [Symbol.asyncDispose]: async () => client.close(),
  };
}

/** The number of the only screen in the list. */
async function findScreen(agent: Agent): Promise<number> {
  return Number(/^\d+/u.exec(await agent.call('list_screens'))?.[0]);
}

/** The place of the first letter. */
function findText(shown: string, text: string): { column: number; row: number } {
  const lines = shown.split('\n');
  const row = lines.findIndex((line) => line.includes(text));
  return { column: (lines[row]?.indexOf(text) ?? 0) + 1, row };
}

async function share(screen: UdonScreen): Promise<void> {
  await screen.waitFor('What should we make?');
  await screen.press(`/share${ENTER}`);
  await screen.waitFor('Share this screen with your agents?');
  await screen.press(ENTER);
  await screen.waitFor('◌ shared');
}

test('an agent writes a message at the screen of the developer, and it says who wrote it', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([{ repeat: 'messages' }]);
  await using agent = await startAgent(desk);
  await share(screen);

  const id = await findScreen(agent);
  const seen = await agent.call('use_screen', {
    id,
    steps: [{ type: 'paint the wall' }, { press: 'enter' }, { waitUntilDone: true }],
  });
  const shown = await screen.waitFor('◉ an agent here');

  expect(seen).toContain(SIGNATURE);
  // Once as the message, and once in what the model got.
  expect(shown.split('paint the wall')).toHaveLength(3);
});

test('what the developer writes at a shared screen stays theirs', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([{ repeat: 'messages' }]);
  await using agent = await startAgent(desk);
  await share(screen);
  await agent.call('use_screen', { id: await findScreen(agent), steps: [{ type: 'paint' }] });

  await screen.press(` the wall${ENTER}`);
  const shown = await screen.waitFor('What is next?');

  expect(shown).toContain('paint the wall');
  expect(shown).not.toContain(SIGNATURE);
});

test.each(['ctrl+r', 'enter', 'escape'])(
  'an agent cannot answer a question of Udon with %s',
  async (key) => {
    const desk = await createDesk();
    await desk.file('.udon/config.yaml').write(JOBS);
    await using screen = await desk.open([{ text: 'Done.' }]);
    await using agent = await startAgent(desk);
    await share(screen);
    const id = await findScreen(agent);

    const asked = await agent.call('use_screen', {
      id,
      steps: [{ type: 'go' }, { press: 'enter' }, { waitUntilDone: true }],
    });
    const answered = await agent.call('use_screen', { id, steps: [{ press: key }] });
    const shown = await agent.call('read_screen', { id });

    expect(asked).toContain('only the developer can answer it');
    expect(answered).toContain('only the developer can answer it');
    expect(shown).toContain('Let these agents watch');
  },
);

test.each([
  [{ press: 'ctrl+c' }],
  [{ press: 'shift+ctrl+c' }],
  [{ type: '/exit' }, { press: 'enter' }],
  [{ press: '\u0003' }],
  [{ press: 'escape' }, { type: '[99;5u' }],
])('an agent cannot leave the Udon of the developer, way %#', async (...steps) => {
  const desk = await createDesk();
  await using screen = await desk.open([{ repeat: 'messages' }]);
  await using agent = await startAgent(desk);
  await share(screen);

  await agent.call('use_screen', { id: await findScreen(agent), steps });
  await screen.press(`still here${ENTER}`);

  await expect(screen.waitFor('What is next?')).resolves.toContain('still here');
});

test.each([
  [{ press: 'shift+tab' }],
  [{ press: 'escape' }, { type: '[Z' }],
  [{ type: '/mode' }, { press: 'enter' }, { press: 'down' }, { press: 'enter' }],
])('an agent cannot change what agents may do, way %#', async (...steps) => {
  const desk = await createDesk();
  await using screen = await desk.open([]);
  await using agent = await startAgent(desk);
  await share(screen);
  const id = await findScreen(agent);

  await agent.call('use_screen', { id, steps });
  const shown = await agent.call('read_screen', { id });

  expect(shown).toContain('free mode');
});

test.each([
  ['', 'free mode'],
  ['/exit', '/exit   '],
])('a click of an agent after "%s" counts as an act of the agent', async (typed, target) => {
  const desk = await createDesk();
  await using screen = await desk.open([{ repeat: 'messages' }]);
  await using agent = await startAgent(desk);
  await share(screen);
  const id = await findScreen(agent);
  await agent.call('use_screen', { id, steps: [{ type: typed }] });
  const click = findText(await screen.waitFor(target), target);

  await agent.call('use_screen', { id, steps: [{ click }, { click }] });

  await expect(screen.waitFor('only you can do that')).resolves.toContain('free mode');
});

test('an agent cannot choose in the panel of the modes that the developer opened', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([]);
  await using agent = await startAgent(desk);
  await share(screen);
  const id = await findScreen(agent);
  await screen.press(`/mode${ENTER}`);
  const click = findText(await screen.waitFor(' manual '), ' manual ');

  const answered = await agent.call('use_screen', { id, steps: [{ click }] });

  expect(answered).toContain('only the developer can answer it');
  await expect(screen.waitFor('free mode')).resolves.toContain(' manual ');
});

test('an agent has no screen after the end of the sharing', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([]);
  await using agent = await startAgent(desk);
  await share(screen);
  const id = await findScreen(agent);

  await screen.press(`/share${ENTER}`);
  await screen.waitUntilGone('an agent here');
  const after = await agent.call('read_screen', { id });

  expect(after).toContain('No screen');
});

test('an agent uses an Udon of its own, and nobody else can', async () => {
  const desk = await createDesk();
  const script = desk.file('answers.json');
  await script.write(JSON.stringify([{ text: 'A red wall.' }]));
  await using agent = await startAgent(desk);
  await using other = await startAgent(desk);
  await agent.call('open_screen', {
    env: { UDON_FAKE_SCRIPT: script.name, UDON_MODEL: 'fake/scripted' },
    folder: desk.repo,
  });
  const id = await findScreen(agent);

  const shown = await agent.call('use_screen', {
    id,
    steps: [{ type: 'paint' }, { press: 'enter' }, { waitUntilDone: true }],
  });
  const others = await other.call('list_screens');
  await agent.call('close_screen', { id });
  const left = await agent.call('list_screens');

  expect(shown).toContain('A red wall.');
  expect(shown).not.toContain(SIGNATURE);
  expect([others, left]).toStrictEqual(['No screen is open to you.', 'No screen is open to you.']);
});

test.each(['home', 'link'])(
  'an own Udon never uses the folder of the developer, as %s',
  async (name) => {
    const desk = await createDesk();
    await mkdir(desk.home, { recursive: true });
    const home = path.join(path.dirname(desk.home), name);
    await symlink(desk.home, path.join(path.dirname(desk.home), 'link'));
    await using agent = await startAgent(desk);

    await expect(agent.call('open_screen', { folder: desk.repo, home })).resolves.toContain(
      'This is the folder of the developer.',
    );
  },
);
