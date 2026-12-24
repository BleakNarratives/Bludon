import { expect, setDefaultTimeout, test } from 'bun:test';

import { createDesk, waitForFile } from './desk.fixture.ts';
import type { Desk } from './desk.fixture.ts';

// Each test runs the real command in a terminal, also on a busy computer.
setDefaultTimeout(120_000);

const ENTER = '\r';
const CONTROL_C = '\u0003';

/** The agent says which process it belongs to, works until the test lets it go on, and then answers. */
const WORK = [
  {
    args: {
      command:
        'echo $PPID > pid; for turn in $(seq 600); do [ -e go ] && break; sleep 0.1; done; echo ok > done',
    },
    tool: 'bash',
  },
  { text: 'All of it is ready.' },
] as const;

test('goes on when the terminal closes, and shows the result later', async () => {
  const desk = await createDesk();
  const closed = await desk.open(WORK);
  await closed.waitFor('What should');
  await closed.press(`do the long job${ENTER}`);
  await waitForFile(desk.file('pid'));
  await closed[Symbol.asyncDispose]();

  await desk.file('go').write('');
  await waitForEnd(desk);
  await using screen = await desk.open([], ['--continue']);

  await expect(screen.waitFor('All of it is ready.')).resolves.toContain('do the long job');
  await expect(desk.file('done').exists()).resolves.toBe(true);
});

test('leaves with /background, and joins the work that still runs', async () => {
  const desk = await createDesk();
  await using first = await desk.open(WORK);
  await first.waitFor('What should');
  await first.press(`do the long job${ENTER}`);
  await waitForFile(desk.file('pid'));
  await first.press(`/background${ENTER}`);
  await expect(first.exited).resolves.toBe(0);
  expect(first.readOutput()).toContain('works on in the background');

  await using second = await desk.open([], ['--resume']);
  await second.waitFor('works now');
  await second.press(ENTER);
  await second.waitFor('do the long job');
  await second.press(`and the short one${ENTER}`);
  await second.waitFor('and the short one');
  await desk.file('go').write('');

  await expect(second.waitFor('All of it is ready.')).resolves.toContain('and the short one');
});

test('leaves no process behind when the developer leaves', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([
    { args: { command: 'echo $PPID > pid' }, tool: 'bash' },
    { text: 'Ready.' },
  ]);
  await screen.waitFor('What should');
  await screen.press(`do it${ENTER}`);
  await screen.waitFor('Ready.');
  await screen.press(CONTROL_C);

  await expect(screen.exited).resolves.toBe(0);
  await expect(waitForEnd(desk)).resolves.toBe('gone');
});

test('opens the session again when its process broke', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([...WORK, { text: 'Never said.' }]);
  await screen.waitFor('What should');
  await screen.press(`do the long job${ENTER}`);
  await waitForFile(desk.file('pid'));
  await desk.file('go').write('');
  process.kill(await readProcess(desk), 'SIGKILL');
  await screen.waitFor('has stopped');

  await screen.press(`go on${ENTER}`);

  await expect(screen.waitFor('All of it is ready.')).resolves.toContain('go on');
});

async function readProcess(desk: Desk): Promise<number> {
  return Number(await desk.file('pid').text());
}

/** Waits until the process of the session has gone. */
async function waitForEnd(desk: Desk): Promise<string> {
  const id = await readProcess(desk);
  const deadline = performance.now() + 20_000;
  while (performance.now() < deadline) {
    try {
      process.kill(id, 0);
    } catch {
      return 'gone';
    }
    await Bun.sleep(20);
  }
  return `process ${id} still runs`;
}
