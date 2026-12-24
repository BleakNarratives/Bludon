import { describe, expect, it, setDefaultTimeout, test } from 'bun:test';
import path from 'node:path';

import type { UdonEvent } from '@udon/events';

import { removeSandboxes } from './containers.fixture.ts';
import { createDesk, finish, waitForFile } from './desk.fixture.ts';
import type { Desk } from './desk.fixture.ts';

setDefaultTimeout(90_000);

const DOCKER = ['--sandbox', 'local:docker'] as const;
const COUNT = { args: { command: 'echo "ran $(wc -l < /opt/log) times"' }, tool: 'bash' } as const;
/** Says if the recipe ran. The command does not hold the text of its output, so a test can wait for it. */
const LOOK = {
  args: { command: 'test -e /opt/log && did=yes || did=no; echo "recipe ran: $did"' },
  tool: 'bash',
} as const;
const READY = 'What should we make?';
const ENTER = '\r';
const ESC = '\u001B';
const CTRL_C = '\u0003';
const noDocker = Bun.which('docker') === null;

describe.skipIf(noDocker)('the recipe of a project', () => {
  it('installs once, and again only when a file of it changed', async () => {
    const desk = await createDesk();
    await allow(desk);
    await writeRecipe(desk, "install: { run: echo run >> /opt/log, when-changed: ['*.lock'] }");
    await desk.file('my.lock').write('1');

    const first = await desk.run(
      ['run', ...DOCKER, 'work'],
      [
        COUNT,
        { args: { command: 'echo 2 > my.lock' }, tool: 'bash' },
        COUNT,
        { repeat: 'results' },
      ],
    );
    const second = await desk.run(['resume', 'again'], [COUNT, { repeat: 'results' }]);
    await removeSandboxes(desk);

    expect(first.text).toContain('ran 1 times');
    expect(first.text).toContain('ran 2 times');
    expect(second.text).toContain('ran 2 times');
  });

  it('tells the agent once what failed, and lets it work', async () => {
    const desk = await createDesk();
    await allow(desk);
    await writeRecipe(desk, 'install: { run: echo no such package; exit 3 }');

    const { events } = await desk.run(
      ['run', ...DOCKER, 'work'],
      [
        { args: { command: 'echo one' }, tool: 'bash' },
        { args: { command: 'echo two' }, tool: 'bash' },
        { text: 'Ok' },
      ],
    );
    await removeSandboxes(desk);

    const [first, second] = readOutputs(events);
    expect(first).toMatch(/no such package[^]*one/u);
    expect(second).toBe('two');
    expect(events.filter((event) => event.type === 'environment')).toMatchObject([
      { state: 'starts' },
      { state: 'failed' },
    ]);
  });

  it.each([
    ['works', 'test -e /opt/log && test -e README.md && touch made.txt', 0],
    ['does not work', 'exit 1', 1],
  ])('says that it %s', async (words, check, exitCode) => {
    const desk = await createDesk();
    await writeRecipe(desk, `install: { run: echo run > /opt/log }\ncheck: ${check}`);

    const told = await desk.tell(['environment', ...DOCKER], '');

    expect(told.shown).toContain(words);
    expect(told.exitCode).toBe(exitCode);
    await expect(desk.file('made.txt').exists()).resolves.toBe(false);
  });

  it('ends a step at the first failure when the step asks for it', async () => {
    const desk = await createDesk();
    await writeRecipe(desk, 'install:\n  run: |\n    set -e\n    false\n    echo went on');

    const { exitCode, shown } = await desk.tell(['environment', ...DOCKER], '');

    expect(exitCode).toBe(1);
    expect(shown).not.toContain('\nwent on');
  });

  it('does not keep the developer waiting when they stop', async () => {
    const desk = await createDesk();
    await allow(desk);
    await writeRecipe(desk, 'install: { run: touch started; sleep 80 }');
    const udon = await desk.start(
      ['run', ...DOCKER, 'work'],
      [{ args: { command: 'echo hi' }, tool: 'bash' }, { text: 'Ok' }],
    );
    await waitForFile(desk.file('started'), 40);

    const start = performance.now();
    udon.kill('SIGINT');
    const { exitCode } = await finish(udon);
    const seconds = (performance.now() - start) / 1000;
    await removeSandboxes(desk);

    expect(exitCode).toBe(130);
    expect(seconds).toBeLessThan(40);
  });

  it('needs quotes around a version that YAML would change', async () => {
    const desk = await createDesk();
    await writeRecipe(desk, 'tools: { python: 3.10 }');

    const { exitCode, shown } = await desk.tell(['environment', ...DOCKER], '');

    expect(exitCode).toBe(1);
    expect(shown).toContain('in quotes');
  });
});

describe.skipIf(noDocker)('a recipe that nobody allowed yet', () => {
  it('does not run without a question, and both sides hear of it', async () => {
    const desk = await createDesk();
    await writeRecipe(desk, 'install: { run: echo run > /opt/log }');

    const { events, text } = await desk.run(
      ['run', ...DOCKER, 'work'],
      [LOOK, { repeat: 'results' }],
    );
    await removeSandboxes(desk);

    expect(text).toContain('did not allow');
    expect(text).toContain('recipe ran: no');
    expect(events.filter((event) => event.type === 'environment')).toMatchObject([
      { state: 'failed', title: '.udon/environment.yaml' },
    ]);
  });

  it('runs after the developer said yes, and Udon asks only once', async () => {
    const desk = await createDesk();
    await writeRecipe(desk, 'install: { run: echo run > /opt/log }');
    const answers = [LOOK, { repeat: 'results' }] as const;

    await using first = await desk.open(answers, DOCKER);
    await first.waitFor(READY);
    await first.press('work');
    await first.press(ENTER);
    const question = await first.waitFor('Run the recipe');
    await first.press(ENTER);
    await first.waitFor('recipe ran: yes');
    await first.press(CTRL_C);
    await first.exited;
    const second = await desk.run(['run', ...DOCKER, 'work'], answers);
    await removeSandboxes(desk);

    expect(question).toContain('echo run > /opt/log');
    expect(second.text).toContain('recipe ran: yes');
  });

  it('does not run after a no, and the agent works', async () => {
    const desk = await createDesk();
    await writeRecipe(desk, 'install: { run: echo run > /opt/log }');

    await using screen = await desk.open([LOOK, { repeat: 'results' }], DOCKER);
    await screen.waitFor(READY);
    await screen.press('work');
    await screen.press(ENTER);
    await screen.waitFor('Run the recipe');
    await screen.press(ESC);
    const shown = await screen.waitFor('recipe ran: no');
    await screen.press(CTRL_C);
    await screen.exited;
    await removeSandboxes(desk);

    expect(shown).not.toContain('Run the recipe');
  });

  it('asks again after another panel was in the way', async () => {
    const desk = await createDesk();
    await writeRecipe(desk, 'install: { run: echo run > /opt/log }');

    await using screen = await desk.open([], DOCKER);
    await screen.waitFor(READY);
    await screen.press('/sandbox');
    await screen.press(ENTER);
    await screen.waitFor('cpu');
    await screen.press(ESC);
    const shown = await screen.waitFor('Run the recipe');
    await screen.press(CTRL_C);
    const exitCode = await screen.exited;

    expect(shown).toContain('echo run > /opt/log');
    expect(exitCode).toBe(0);
  });
});

test('never installs on the computer of the developer', async () => {
  const desk = await createDesk();
  const mark = path.join(desk.repo, '../installed');
  await writeRecipe(desk, `install: { run: touch '${mark}' }`);

  await desk.run(
    ['run', '--sandbox', 'local:folder', 'work'],
    [{ args: { command: 'echo hi' }, tool: 'bash' }, { text: 'Ok' }],
  );
  const { exitCode, shown } = await desk.tell(['environment', '--sandbox', 'local:folder'], '');

  expect(exitCode).toBe(1);
  expect(shown).toContain('has no wall');
  await expect(Bun.file(mark).exists()).resolves.toBe(false);
});

// This one loads about 150 MB: UDON_TEST_TOOLS=1.
describe.skipIf(noDocker || !isAsked())('the tools of a recipe', () => {
  it('are there for each command', async () => {
    const desk = await createDesk();
    await allow(desk);
    await writeRecipe(
      desk,
      'system: [lsof]\ntools: { bun: 1.5.0, node: 24 }\ninstall: { run: bun --version > /opt/seen }',
    );

    const { text } = await desk.run(
      ['run', ...DOCKER, 'work'],
      [
        { args: { command: 'cat /opt/seen; node --version; command -v lsof' }, tool: 'bash' },
        { repeat: 'results' },
      ],
    );
    await removeSandboxes(desk);

    expect(text).toMatch(/1\.5\.0\nv24\.[^]*lsof/u);
  });
});

async function writeRecipe(desk: Desk, text: string): Promise<void> {
  await desk.file('.udon/environment.yaml').write(`${text}\n`);
}

/** The developer allows the recipes of this project. */
async function allow(desk: Desk): Promise<void> {
  await writeRecipe(desk, 'check: exit 0');
  const { exitCode, shown } = await desk.tell(['environment', ...DOCKER], '');
  if (exitCode !== 0) {
    throw new Error(shown);
  }
}

function isAsked(): boolean {
  return Bun.env['UDON_TEST_TOOLS'] === '1';
}

function readOutputs(events: readonly UdonEvent[]): readonly string[] {
  return events.flatMap((event) => (event.type === 'tool_ended' ? [event.output] : []));
}
