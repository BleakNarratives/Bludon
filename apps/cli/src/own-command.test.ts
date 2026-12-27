import { expect, setDefaultTimeout, test } from 'bun:test';

import { createDesk } from './desk.fixture.ts';
import { ENTER, findScreen, share, startAgent } from './share.fixture.ts';
import { isRunning } from './terminal.fixture.ts';

// Each test runs the real command, also on a busy computer.
setDefaultTimeout(120_000);

const ESCAPE = '\u001B';
const LOOK_MS = 50;
/** The turn ends a moment after its last word. */
const TURN_END_MS = 500;
const NEXT_MODE = '\u001B[Z';

test('! runs a command, shows its output, and the agent sees it with the next message', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([{ repeat: 'messages' }]);
  await screen.waitFor('What should we make?');
  await screen.press('!echo red > wall.txt; echo $((40 + 2)) walls');
  await screen.waitFor('enter runs');
  await screen.press(ENTER);
  await screen.waitFor('42 walls');
  await screen.press(`fix it${ENTER}`);

  const shown = await screen.waitFor('What is next?');

  // Once as the output, and once in what the model got.
  expect(shown.split('42 walls')).toHaveLength(3);
  await expect(desk.file('wall.txt').text()).resolves.toBe('red\n');
});

test('the last lines of a command show while it runs', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([]);
  await screen.waitFor('What should we make?');
  await screen.press(
    `!seq 60 $((100 + 30)); printf "$((5 + 5))%%\\r$((10 + 10))%%\\r"; until [ -e go ]; do sleep 0.1; done; echo $((40 + 2)) walls${ENTER}`,
  );
  const live = await screen.waitFor('20%');
  await desk.file('go').write('');
  const ended = await screen.waitFor('42 walls');

  expect(live).toContain('esc stops');
  expect(live).not.toMatch(/10%|\b110\b/u);
  // At the end more lines are there, and each of them once.
  expect(ended.match(/\b110\b/gu)).toHaveLength(1);
  expect(ended.match(/\b130\b/gu)).toHaveLength(1);
});

test('a command goes on after the agent has ended its turn', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([
    { text: `${'a blue wall '.repeat(60)} The last wall.`, tokensPerSecond: 100 },
  ]);
  await screen.waitFor('What should we make?');
  await screen.press(`paint${ENTER}`);
  await screen.waitFor('a blue wall');
  await screen.press(`!until [ -e go ]; do sleep 0.1; done; echo $((40 + 2)) walls${ENTER}`);
  await screen.waitFor('The last wall.');
  await Bun.sleep(TURN_END_MS);
  await desk.file('go').write('');

  await expect(screen.waitFor('42 walls')).resolves.toContain('you ran');
});

test('a command goes on after the turn of the agent has failed, and the next message waits', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([
    { args: { command: 'until [ -e end ]; do sleep 0.1; done' }, tool: 'bash' },
    { refuses: 'login' },
    { text: 'A blue wall.' },
  ]);
  await screen.waitFor('What should we make?');
  await screen.press(`paint${ENTER}`);
  await screen.waitFor('until [ -e end ]');
  await screen.press(`!echo $((40 + 2)) walls; sleep 100${ENTER}`);
  await screen.waitFor('42 walls');
  await desk.file('end').write('');
  await screen.waitFor('no login that works');
  await screen.press(`paint it${ENTER}`);
  await screen.waitFor('esc reads your message now');
  await screen.press(ESCAPE);

  await expect(screen.waitFor('A blue wall.')).resolves.toContain('[aborted]');
});

test('a command that fails says why', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([]);
  await screen.waitFor('What should we make?');
  await screen.press(`!echo $((40 + 2)) walls; seq 20; exit 3${ENTER}`);

  await expect(screen.waitFor('[exit code 3]')).resolves.toContain('42 walls');
});

test('esc stops a command, and a message that waited for it goes on', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([{ text: 'A blue wall.' }]);
  await screen.waitFor('What should we make?');
  await screen.press(`!echo starts; sleep 100${ENTER}`);
  await screen.waitFor('esc stops');
  await screen.press(`paint it${ENTER}`);
  await screen.waitFor('esc reads your message now');
  await screen.press(ESCAPE);

  await expect(screen.waitFor('A blue wall.')).resolves.toContain('stopped');
});

test('a command runs while the agent works, and manual mode does not ask about it', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([{ text: 'a blue wall '.repeat(200), tokensPerSecond: 40 }]);
  await screen.waitFor('free mode');
  await screen.press(NEXT_MODE);
  await screen.waitFor('auto mode');
  await screen.press(NEXT_MODE);
  await screen.waitFor('manual mode');
  await screen.press(`paint${ENTER}`);
  await screen.waitFor('a blue wall');
  await screen.press(`!echo $((40 + 2)) walls${ENTER}`);

  await expect(screen.waitFor('42 walls')).resolves.toContain('esc stops');
});

test('a session that goes on shows the commands of the developer', async () => {
  const desk = await createDesk();
  const first = await desk.open([{ text: 'Hi.' }]);
  await first.waitFor('What should we make?');
  await first.press(`hello${ENTER}`);
  await first.waitFor('What is next?');
  await first.press(`!echo $((40 + 2)) walls${ENTER}`);
  await first.waitFor('42 walls');
  await first.press(`/exit${ENTER}`);
  await first.exited;

  await using screen = await desk.open([], ['--continue']);

  await expect(screen.waitFor('42 walls')).resolves.toContain('you ran');
});

test('a command before the first message leaves a session that opens again', async () => {
  const desk = await createDesk();
  const first = await desk.open([]);
  await first.waitFor('What should we make?');
  await first.press(`!echo $((40 + 2)) walls${ENTER}`);
  await first.waitFor('42 walls');
  await first.press(`/exit${ENTER}`);
  await first.exited;

  await using screen = await desk.open([{ text: 'Hi again.' }], ['--continue']);
  await screen.waitFor('What should we make?');
  await screen.press(`hello${ENTER}`);

  await expect(screen.waitFor('Hi again.')).resolves.toContain('hello');
});

test('a command runs in the sandbox, and ends when the developer leaves', async () => {
  const desk = await createDesk();
  const screen = await desk.open([], ['--sandbox', 'local:folder']);
  const place = Bun.file(`${desk.home}/place`);
  await screen.waitFor('What should we make?');
  await screen.press(`!echo "$$ $PWD" > '${place.name}'; sleep 100${ENTER}`);
  await screen.waitFor('esc stops');
  while (!(await place.exists())) {
    await Bun.sleep(LOOK_MS);
  }
  const written = await place.text();
  const [id = '', folder] = written.trim().split(' ');
  await screen.press(`/exit${ENTER}`);
  await screen.exited;

  expect(folder).not.toBe(desk.repo);
  expect(isRunning(Number(id))).toBe(false);
});

test('an agent at a shared screen cannot run a command', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([]);
  await using agent = await startAgent(desk);
  await share(screen);

  await agent.call('use_screen', {
    id: await findScreen(agent),
    steps: [{ type: '!echo red > wall.txt' }, { press: 'enter' }],
  });

  await screen.waitFor('only you can run one here');
  await expect(desk.file('wall.txt').exists()).resolves.toBe(false);
});
