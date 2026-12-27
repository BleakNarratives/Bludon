import { expect, setDefaultTimeout, test } from 'bun:test';

import type { FakeStep } from '@udon/model-fake';

import { createDesk } from './desk.fixture.ts';
import type { UdonScreen } from './terminal.fixture.ts';

// Each test runs the real command in a terminal, also on a busy computer.
setDefaultTimeout(120_000);

const ENTER = '\r';
const CONTROL_C = '\u0003';
const CONTROL_R = '\u0012';
const SHIFT_TAB = '\u001B[Z';
/** The answer of a terminal that knows the protocol of the status. */
const KNOWS_STATUS = '\u001B]7501;?\u001B\\';
const TOKEN = 'dummy-token-replace-me';

test('tells the terminal when it works, asks, is done and leaves', async () => {
  const write = { args: { content: 'hi', path: 'new.txt' }, tool: 'write' };
  await using screen = await openScreen([write, { text: 'All done.' }]);
  await screen.press(KNOWS_STATUS);
  await waitForReport(screen, 'state=idle');
  await goToManualMode(screen);
  await screen.press(`write it${ENTER}`);
  await waitForReport(screen, 'state=blocked');
  await screen.press(CONTROL_R);
  await waitForReport(screen, 'state=done');
  await leave(screen);

  const states = readStatus(screen).map(({ state }) => state);
  expect(states.slice(0, 3)).toStrictEqual(['idle', 'working', 'blocked']);
  expect(states.slice(-2)).toStrictEqual(['done', 'clear']);
});

test('says nothing to a terminal that does not know the protocols', async () => {
  await using screen = await openScreen([{ text: 'All done.' }]);
  await screen.press(`do it${ENTER}`);
  await screen.waitFor('What is next?');
  await leave(screen);

  expect(readStatus(screen)).toStrictEqual([]);
  expect(readResume(screen)).toStrictEqual([]);
});

test('names the command that opens the session, also after a new one starts', async () => {
  await using screen = await openScreen([{ text: 'One.' }], { OSC7577_TOKEN: TOKEN });
  await screen.press(`the first job${ENTER}`);
  await screen.waitFor('What is next?');
  await screen.press(`/new${ENTER}`);
  await waitForReport(screen, 'clear=1');
  await screen.press(`the second job${ENTER}`);
  await waitForReport(screen, 'argv=', 2);
  await screen.waitFor('What is next?');
  await leave(screen);

  const [first, cleared, second, ...others] = readResume(screen);
  // Udon also prints the command when the developer leaves.
  const printed = /udon --resume \S+/u.exec(screen.readOutput())?.[0];
  expect(first).toMatch(/^udon --resume [\da-f-]{36}$/u);
  expect(second).not.toBe(first);
  expect([cleared, second, ...others]).toStrictEqual(['', printed, '']);
});

test('leaves the command to the terminal when somebody stops Udon', async () => {
  const screen = await openScreen([{ text: 'One.' }], { OSC7577_TOKEN: TOKEN });
  await screen.press(`the first job${ENTER}`);
  await screen.waitFor('What is next?');
  await screen[Symbol.asyncDispose]();

  expect(readResume(screen)).toStrictEqual([expect.stringContaining('udon --resume')]);
});

test('gives the token of the terminal to no command', async () => {
  const look = { args: { command: 'echo "token:$OSC7577_TOKEN:"' }, tool: 'bash' };
  await using screen = await openScreen([look, { repeat: 'results' }], { OSC7577_TOKEN: TOKEN });
  await screen.press(`look${ENTER}`);

  await expect(screen.waitFor('token::')).resolves.not.toContain(TOKEN);
});

test('shows the name of the session as the title', async () => {
  await using screen = await openScreen([{ text: 'All done.' }]);
  await screen.press(`make a noodle${ENTER}`);
  await screen.waitFor('What is next?');
  await screen.press(`/rename the soup${ENTER}`);
  await screen.waitFor('renamed');
  await leave(screen);

  expect(readTitles(screen)).toStrictEqual(['🍜 Udon', '🍜 make a noodle', '🍜 the soup', '']);
});

async function openScreen(
  answers: readonly FakeStep[],
  env: Record<string, string> = {},
): Promise<UdonScreen> {
  const desk = await createDesk();
  const screen = await desk.open(answers, [], env);
  await screen.waitFor('What should we make?');
  return screen;
}

async function goToManualMode(screen: UdonScreen): Promise<void> {
  for (const mode of ['auto mode', 'manual mode']) {
    await screen.press(SHIFT_TAB);
    await screen.waitFor(mode);
  }
}

async function leave(screen: UdonScreen): Promise<void> {
  await screen.press(CONTROL_C);
  await screen.exited;
}

type Report = Readonly<Record<string, string>>;

function readStatus(screen: UdonScreen): readonly Report[] {
  return readReports(screen, '7501');
}

/** The commands, in order. An empty one takes the last one back. */
function readResume(screen: UdonScreen): readonly string[] {
  return readReports(screen, '7577').map(({ argv }) =>
    (argv ?? '')
      .split(',')
      .map((word) => Buffer.from(word, 'base64').toString())
      .join(' '),
  );
}

function readReports(screen: UdonScreen, code: string): readonly Report[] {
  return readBodies(screen, code)
    .filter((body) => body !== '?')
    .map((body) =>
      Object.fromEntries(
        body.split(':').map((pair) => {
          const at = pair.indexOf('=');
          return [pair.slice(0, at), pair.slice(at + 1)];
        }),
      ),
    );
}

/** What Udon sent to the terminal with this number, in order. */
function readBodies(screen: UdonScreen, code: string): readonly string[] {
  const sequence = new RegExp(`\\u001B\\]${code};(?<body>[^\\u0007\\u001B]*)`, 'gu');
  return [...screen.readOutput().matchAll(sequence)].map(({ groups }) => groups?.['body'] ?? '');
}

async function waitForReport(screen: UdonScreen, text: string, times = 1): Promise<void> {
  const deadline = performance.now() + 30_000;
  while (screen.readOutput().split(text).length <= times) {
    if (performance.now() > deadline) {
      throw new Error(`Udon did not report "${text}" in time.`);
    }
    await Bun.sleep(20);
  }
}

function readTitles(screen: UdonScreen): readonly string[] {
  return readBodies(screen, '[02]');
}
