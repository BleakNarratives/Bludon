import { describe, expect, it, setDefaultTimeout } from 'bun:test';

import { removeSandboxes, waitForState } from './containers.fixture.ts';
import { createDesk } from './desk.fixture.ts';
import { writeRecipe } from './recipe.fixture.ts';

// Saving an image takes long while other programs use the disk of the engine.
setDefaultTimeout(240_000);

const DOCKER = ['--sandbox', 'local:docker'] as const;
const RECIPE = "install: { run: echo run >> /opt/log, when-changed: ['*.lock'] }";
const COUNT = [
  {
    args: { command: 'echo "ran $(wc -l < /opt/log) times"; cat README.md; git log --oneline' },
    tool: 'bash',
  },
  { repeat: 'results' },
] as const;

describe.skipIf(Bun.which('docker') === null)('what a recipe installed', () => {
  it('is there at once in the next sandbox, with the newest files', async () => {
    const desk = await createDesk();
    await writeRecipe(desk, RECIPE);
    await desk.tell(['environment', ...DOCKER], '');
    await desk.file('README.md').write('A newer text');

    const { events, text } = await desk.run(['run', ...DOCKER, 'work'], COUNT);
    await removeSandboxes(desk);

    expect(text).toContain('ran 1 times');
    expect(text).toContain('A newer text');
    expect(events.filter((event) => event.type === 'environment')).toBeEmpty();
    await expect(desk.file('README.md').text()).resolves.toBe('A newer text');
  });

  it('stays, and the install command runs again when its files changed', async () => {
    const desk = await createDesk();
    await writeRecipe(desk, RECIPE);
    await desk.tell(['environment', ...DOCKER], '');
    await desk.file('my.lock').write('1');

    const { text } = await desk.run(['run', ...DOCKER, 'work'], COUNT);
    await removeSandboxes(desk);

    expect(text).toContain('ran 2 times');
  });

  it('is saved while a session goes on, without the work of the agent', async () => {
    const desk = await createDesk();
    await writeRecipe(desk, 'check: exit 0');
    await desk.tell(['environment', ...DOCKER], '');
    await removeSandboxes(desk);
    await writeRecipe(desk, RECIPE);

    await using screen = await desk.open(
      [{ args: { command: 'echo mine >> /opt/log; echo done' }, tool: 'bash' }, { text: 'Ok' }],
      DOCKER,
    );
    await screen.waitFor('What should we make?');
    await screen.press('work\r');
    await waitForState(desk);
    await screen.press('\u0003');
    await screen.exited;
    const { events, text } = await desk.run(['run', ...DOCKER, 'work'], COUNT);
    await removeSandboxes(desk);

    expect(text).toContain('ran 1 times');
    expect(events.filter((event) => event.type === 'environment')).toBeEmpty();
  });
});
