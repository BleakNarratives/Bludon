import { describe, expect, it, setDefaultTimeout } from 'bun:test';

import { hasSandbox, linkPrograms, readSandboxes, removeSandboxes } from './containers.fixture.ts';
import { createDesk } from './desk.fixture.ts';
import { writeRecipe } from './recipe.fixture.ts';

setDefaultTimeout(240_000);

const ANSWER = [{ text: 'Hello.' }] as const;
const LOOK = { args: { command: 'true' }, tool: 'bash' } as const;

describe('a session without a named sandbox', () => {
  it('works in the folder of a project that has no recipe, and says so', async () => {
    const desk = await createDesk();

    await using screen = await desk.open(ANSWER);
    const shown = await screen.waitFor('no sandbox');
    const { events } = await desk.run(['run', 'hi'], ANSWER);

    expect(shown).toContain('What should we make?');
    expect(events[0]).toMatchObject({ folder: desk.repo, sandbox: null });
  });

  it.skipIf(Bun.which('docker') === null)(
    'opens a project with a recipe in a container',
    async () => {
      const desk = await createDesk();
      await writeRecipe(desk, 'check: exit 0');

      const { events } = await desk.run(['run', 'hi'], ANSWER);
      await removeSandboxes(desk);

      expect(JSON.stringify(events[0])).toMatch(/"sandbox":"local:/u);
    },
  );

  it.skipIf(Bun.which('docker') === null)(
    'stays in a container after an agent deleted the recipe, and says so',
    async () => {
      const desk = await createDesk();
      await writeRecipe(desk, 'check: exit 0');
      const deletion = { args: { command: 'rm -r .udon' }, tool: 'bash' };
      await desk.run(['run', 'delete it'], [deletion, ...ANSWER]);
      const isLeft = await desk.file('.udon/environment.yaml').exists();

      const { events } = await desk.run(['run', 'hi'], ANSWER);
      await removeSandboxes(desk);

      expect(isLeft).toBe(false);
      expect(JSON.stringify(events[0])).toMatch(/"sandbox":"local:/u);
      expect(JSON.stringify(events)).toContain('now it is gone');
    },
  );

  it.skipIf(Bun.which('docker') === null)(
    'keeps the work of an agent from the list out of the project',
    async () => {
      const desk = await createDesk();
      await writeRecipe(desk, 'check: exit 0');
      const work = { args: { command: 'echo blue > wall.txt' }, tool: 'bash' };
      await using list = await desk.open([work, { text: 'It is painted.' }], ['agents']);
      await list.waitFor('no agents yet');
      await list.press('paint the wall\r');
      const shown = await list.waitFor('It is painted.');
      await list.press('\u0003');
      await list.exited;
      await removeSandboxes(desk);

      expect(shown).toMatch(/paint the wall .*local/u);
      expect(shown).not.toContain('failed');
      await expect(desk.file('wall.txt').exists()).resolves.toBe(false);
    },
  );

  it.skipIf(Bun.which('docker') === null)(
    'deletes the container of a session together with the session',
    async () => {
      const desk = await createDesk();
      await writeRecipe(desk, 'check: exit 0');
      await desk.run(['run', 'hi'], ANSWER);
      const [sandbox = ''] = readSandboxes(desk);
      const before = await hasSandbox(desk, sandbox);
      await using screen = await desk.open(ANSWER, ['--resume']);
      await screen.waitFor('ctrl+x deletes');
      await screen.waitFor('Hello.');
      await screen.press('\u0018');
      const question = await screen.waitFor('ctrl+x again');
      await screen.press('\u0018');
      await screen.waitFor('Nothing here');
      const after = await hasSandbox(desk, sandbox);
      await removeSandboxes(desk);

      expect(question).toContain('with its sandbox');
      expect({ after, before }).toStrictEqual({ after: false, before: true });
    },
  );

  it.skipIf(Bun.which('docker') === null)(
    'leaves before a slow sandbox has stopped, and the next session waits for its folder',
    async () => {
      const desk = await createDesk();
      const run = "trap '' TERM; touch /tmp/up; while :; do sleep 1; done";
      await writeRecipe(
        desk,
        `services: { stubborn: { run: "${run}", ready: test -e /tmp/up } }\ncheck: exit 0`,
      );
      await desk.tell(['environment', '--sandbox', 'local:docker'], '');
      await using screen = await desk.open([LOOK, ...ANSWER], ['--sandbox', 'local:docker']);
      await screen.waitFor('What should');
      await screen.press('hi\r');
      await screen.waitFor('Hello.');
      await screen.waitFor('What is next?');
      const start = performance.now();
      await screen.press('\u0003');
      await screen.exited;
      const seconds = (performance.now() - start) / 1000;
      const { events } = await desk.run(['run', '--sandbox', 'local:docker', 'hi'], ANSWER);
      const waited = (performance.now() - start) / 1000;
      await removeSandboxes(desk);

      // The service gets ten seconds to end.
      expect(seconds).toBeLessThan(5);
      expect(waited).toBeGreaterThan(9);
      expect(events[0]).toMatchObject({ isCopy: false });
    },
  );

  it('stops when no engine runs, and works in the folder only when the developer says so', async () => {
    const desk = await createDesk(undefined, await linkPrograms('git', 'sh', 'bash'));
    await writeRecipe(desk, 'check: exit 0');

    const stopped = await desk.run(['run', 'hi'], ANSWER);
    const { events } = await desk.run(['run', '--sandbox', 'none', 'hi'], ANSWER);

    expect(stopped).toMatchObject({ events: [], exitCode: 1 });
    expect(stopped.problem).toContain('--sandbox none');
    expect(events[0]).toMatchObject({ sandbox: null });
  });
});
