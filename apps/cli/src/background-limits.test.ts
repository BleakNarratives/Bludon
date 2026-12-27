import { expect, setDefaultTimeout, test } from 'bun:test';
import path from 'node:path';

import { createDesk, waitForFile } from './desk.fixture.ts';
import type { Desk } from './desk.fixture.ts';

// Each test runs the real command in a terminal, also on a busy computer.
setDefaultTimeout(120_000);

const ENTER = '\r';

test('stops a session that works too long without a screen, and says so', async () => {
  const desk = await createDesk();
  await configure(desk, 'background: { minutes: 0.02 }');
  await leaveWorking(desk, [
    { args: { command: 'touch started; sleep 60; touch done' }, tool: 'bash' },
    { text: 'Never said.' },
  ]);

  await using screen = await waitForState(desk, 'needs you', [{ text: 'On it again.' }]);
  await screen.press(ENTER);
  const shown = await screen.waitFor('Udon stopped this session after 0.02 minutes');
  await screen.press(`go on${ENTER}`);

  await expect(screen.waitFor('On it again.')).resolves.toContain('go on');
  expect(shown).toContain('in the middle of its work');
  await expect(desk.file('done').exists()).resolves.toBe(false);
});

test('stops a session that cannot get a copy, before it changes the project', async () => {
  const desk = await createDesk();
  // The project is now the folder around it, and that one holds the home folder.
  const git = Bun.spawn(['git', 'init', '-q', path.dirname(desk.repo)], { windowsHide: true });
  await git.exited;
  await leaveWorking(desk, createWork());
  await desk.file('go').write('');

  await using screen = await waitForState(desk, 'needs you');
  await screen.press(ENTER);

  // A long path in this sentence moves the end of the line.
  await expect(screen.waitFor('could not get a copy')).resolves.toMatch(
    /holds\s+your\s+home\s+folder/u,
  );
  await expect(desk.file('done').exists()).resolves.toBe(false);
});

test('lets a session wait between two steps while enough others work', async () => {
  const first = await createDesk();
  const second = await createDesk(first.home);
  await configure(first, 'background: { at-once: 1 }');
  await leaveWorking(first, createWork());
  await leaveWorking(second, createWork());

  await second.file('go').write('');
  await using screen = await waitForState(second, ' waits');
  await first.file('go').write('');
  await using ended = await waitForState(second, 'Both steps are done.');

  expect(ended.readOutput()).toContain('do the long job');
  expect(screen.readOutput()).not.toContain('Never said.');
});

test('a session that waits for an answer leaves its place to another one', async () => {
  const desk = await createDesk();
  await configure(desk, 'background: { at-once: 1 }');
  await Bun.write(path.join(desk.home, 'state/screen.json'), '{"mode":"manual"}');
  const step = { args: { command: 'echo red > wall.txt' }, tool: 'bash' } as const;
  await using list = await desk.open([step, { text: 'Painted.' }], ['agents']);
  await list.waitFor('no agents yet');
  await list.press(`the first job${ENTER}`);
  await list.waitFor('1 needs you');
  await list.press(`the second job${ENTER}`);

  // Only a session with a place can ask.
  await expect(list.waitFor('2 needs you')).resolves.toContain('the second job');
});

test('names a mistake in the config', async () => {
  const desk = await createDesk();
  await configure(desk, 'background: { at-once: many }');
  await using screen = await desk.open([{ text: 'Never said.' }]);
  await screen.waitFor('What should');

  await screen.press(`do it${ENTER}`);

  await expect(screen.waitFor('config.yaml is not valid')).resolves.toContain('at-once');
});

async function configure(desk: Desk, text: string): Promise<void> {
  await Bun.write(path.join(desk.home, 'config.yaml'), text);
}

/** Two steps, and the test says when the first one ends. */
function createWork(): Parameters<Desk['open']>[0] {
  const wait = 'for turn in $(seq 600); do [ -e go ] && break; sleep 0.1; done';
  return [
    { args: { command: `touch started; ${wait}` }, tool: 'bash' },
    { args: { command: 'touch done' }, tool: 'bash' },
    { text: 'Both steps are done.' },
  ];
}

async function leaveWorking(desk: Desk, answers: Parameters<Desk['open']>[0]): Promise<void> {
  await using screen = await desk.open(answers);
  await screen.waitFor('What should');
  await screen.press(`do the long job${ENTER}`);
  await waitForFile(desk.file('started'));
  await screen.press(`/background${ENTER}`);
  await screen.exited;
}

/** Opens the list again until it shows the state, because the list does not change while it is open. */
async function waitForState(
  desk: Desk,
  state: string,
  answers: Parameters<Desk['open']>[0] = [],
): ReturnType<Desk['open']> {
  for (;;) {
    const screen = await desk.open(answers, ['--resume']);
    const shown = await screen.waitFor('do the long job');
    if (shown.includes(state)) {
      return screen;
    }
    await screen[Symbol.asyncDispose]();
  }
}
