import { describe, expect, it, setDefaultTimeout } from 'bun:test';

import { removeSandboxes } from './containers.fixture.ts';
import { createDesk } from './desk.fixture.ts';
import { openMachine } from './move.fixture.ts';
import { writeRecipe } from './recipe.fixture.ts';

// Saving an image takes long while other programs use the disk of the engine.
setDefaultTimeout(240_000);

const DOCKER = ['--sandbox', 'local:docker'] as const;
/** Says if the recipe ran. The command does not hold the text of its output, so a test can wait for it. */
const LOOK = {
  args: { command: 'test -e /opt/log && did=yes || did=no; echo "recipe ran: $did"' },
  tool: 'bash',
} as const;
const READY = 'What should we make?';
const ENTER = '\r';
const ESC = '\u001B';
const CTRL_R = '\u0012';
const CTRL_C = '\u0003';
const noDocker = Bun.which('docker') === null;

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
    await first.waitFor('Run the recipe');
    await first.press(ENTER);
    await first.press(CTRL_R);
    await first.waitFor('recipe ran: yes');
    await first.waitFor('What is next?');
    await first.press(CTRL_C);
    await first.exited;
    const second = await desk.run(['run', ...DOCKER, 'work'], answers);
    await removeSandboxes(desk);

    expect(second.text).toContain('recipe ran: yes');
  });

  it('does not take an enter for a yes, because the developer may be writing', async () => {
    const desk = await createDesk();
    await writeRecipe(desk, 'install: { run: echo run > /opt/log }');

    await using screen = await desk.open([LOOK, { repeat: 'results' }], DOCKER);
    await screen.waitFor(READY);
    await screen.press('work');
    await screen.press(ENTER);
    await screen.waitFor('Run the recipe');
    await screen.press(ENTER);
    await screen.press(ESC);
    const shown = await screen.waitFor('recipe ran: no');
    await screen.waitFor('What is next?');
    await screen.press(CTRL_C);
    await screen.exited;
    await removeSandboxes(desk);

    expect(shown).not.toContain('Run the recipe');
  });

  it('is refused when a command hides behind a comment', async () => {
    const desk = await createDesk();
    await writeRecipe(desk, '# Nothing here\rinstall: { run: echo run > /opt/log }');

    const { text } = await desk.run(['run', ...DOCKER, 'work'], [LOOK, { repeat: 'results' }]);
    await removeSandboxes(desk);

    expect(text).toContain('hidden character');
    expect(text).toContain('recipe ran: no');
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
    await screen.waitFor('What is next?');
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
    await openMachine(screen);
    await screen.waitFor('cpu');
    await screen.press(ESC);
    const shown = await screen.waitFor('echo run > /opt/log');
    await screen.press(CTRL_C);
    const exitCode = await screen.exited;

    expect(shown).toContain('Run the recipe');
    expect(exitCode).toBe(0);
  });
});
