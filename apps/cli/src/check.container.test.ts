import { describe, expect, it, setDefaultTimeout, test } from 'bun:test';

import { removeSandboxes } from './containers.fixture.ts';
import { createDesk } from './desk.fixture.ts';
import type { Desk } from './desk.fixture.ts';
import { writeRecipe } from './recipe.fixture.ts';

// Saving an image takes long while other programs use the disk of the engine.
setDefaultTimeout(240_000);

const DOCKER = ['--sandbox', 'local:docker'] as const;
const READY = 'What should we make?';
const CTRL_C = '\u0003';

describe.skipIf(Bun.which('docker') === null)('the check in a clean sandbox', () => {
  it('finds what works only in the sandbox of the agent, and the agent hears of it', async () => {
    const desk = await createDesk();
    await allow(desk, 'test ! -e app.txt || cat /opt/left-over');

    await using screen = await desk.open(
      [
        { args: { command: 'touch app.txt /opt/left-over && echo done' }, tool: 'bash' },
        { text: 'It works for me.' },
        { repeat: 'messages' },
      ],
      DOCKER,
    );
    await screen.waitFor(READY);
    await screen.press('work\r');
    await screen.waitFor('It works for me.');
    const failed = await screen.waitFor('✗ failed');
    await screen.press('repair it\r');
    const told = await screen.waitFor('ended with exit code 1');
    await screen.waitFor('What is next?');
    await screen.press(CTRL_C);
    await screen.exited;
    await removeSandboxes(desk);

    expect(failed).toContain('/opt/left-over');
    expect(told).toContain('new sandbox, where only the recipe ran');
  });

  it('says how many tests did not run, and when the files changed since', async () => {
    const desk = await createDesk();
    await allow(desk, 'echo " 2 pass"; echo " 20 skip"');

    await using screen = await desk.open(
      [{ args: { command: 'touch app.txt' }, tool: 'bash' }, { text: 'Ready.' }],
      DOCKER,
    );
    await screen.waitFor(READY);
    await screen.press('work\r');
    const passed = await screen.waitFor('✓ passed');
    await desk.file('README.md').write('Another text');
    await screen.press('/check\r');
    await screen.waitFor('r runs it again');
    const old = await screen.waitFor('check is old');
    await screen.press('r');
    await screen.waitUntilGone('check is old');
    const again = await screen.waitFor('✓ check passed');
    await screen.press(CTRL_C);
    await screen.exited;
    await removeSandboxes(desk);

    expect(passed).toContain('20 tests did not run');
    expect(old).toContain('the files changed since');
    expect(again).toContain('r runs it again');
  });

  it('ends before a session without a screen closes', async () => {
    const desk = await createDesk();
    await allow(desk, 'sleep 1');

    await using first = await desk.open(
      [{ args: { command: 'touch app.txt; sleep 2' }, tool: 'bash' }, { text: 'Ready.' }],
      DOCKER,
    );
    await first.waitFor(READY);
    await first.press('work\r');
    await first.waitFor('touch app.txt');
    await first.press('/background\r');
    await first.exited;
    await Bun.sleep(10_000);
    await using second = await desk.open([], ['--continue']);
    const shown = await second.waitFor('✓ passed');
    await second.press(CTRL_C);
    await second.exited;
    await removeSandboxes(desk);

    expect(shown).toContain('sleep 1');
  });
});

test('says that a session without a sandbox has no clean place', async () => {
  const desk = await createDesk();

  await using screen = await desk.open([], ['--sandbox', 'local:folder']);
  await screen.waitFor(READY);
  await screen.press('/check\r');

  await expect(screen.waitFor('The check needs a sandbox')).resolves.toContain('/sandbox');
});

/** The developer allows the recipe of this project. */
async function allow(desk: Desk, check: string): Promise<void> {
  await writeRecipe(desk, `check: '${check}'`);
  const { exitCode, shown } = await desk.tell(['environment', ...DOCKER], '');
  if (exitCode !== 0) {
    throw new Error(shown);
  }
}
