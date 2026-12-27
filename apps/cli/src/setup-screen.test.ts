import { expect, setDefaultTimeout, test } from 'bun:test';

import { linkPrograms } from './containers.fixture.ts';
import { createDesk } from './desk.fixture.ts';
import type { Desk } from './desk.fixture.ts';

// Each test runs the real command in a terminal, also on a busy computer.
setDefaultTimeout(120_000);

const HINT = 'This project has no recipe';

/** What stands on the screen when the developer wrote something and got an answer. */
async function look(desk: Desk): Promise<string> {
  await using screen = await desk.open([{ text: 'Hello.' }], ['--sandbox', 'none']);
  await screen.waitFor('What should we make?');
  await screen.press('hi\r');
  await screen.waitFor('Hello.');
  const shown = await screen.waitFor('What is next?');
  await screen.press('\u0003');
  await screen.exited;
  return shown;
}

test('tells once that a project can get a recipe', async () => {
  const desk = await createDesk();
  await Bun.$`git init --quiet`.cwd(desk.repo);

  const first = await look(desk);
  const second = await look(desk);

  expect(first).toContain(HINT);
  expect(first).toContain('/setup');
  expect(second).not.toContain(HINT);
});

test('says nothing about recipes in a folder without git, and in a project with one', async () => {
  const folder = await createDesk();
  const project = await createDesk();
  await Bun.$`git init --quiet`.cwd(project.repo);
  await project.file('.udon/environment.yaml').write('check: exit 0');

  await expect(look(folder)).resolves.not.toContain(HINT);
  await expect(look(project)).resolves.not.toContain(HINT);
});

test('says why it cannot set up a project without a container engine', async () => {
  const desk = await createDesk(undefined, await linkPrograms('git'));
  await using screen = await desk.open([{ text: 'Hello.' }]);
  await screen.waitFor('What should we make?');
  await screen.press('/setup\r');

  const shown = await screen.waitFor('No container engine runs');
  await screen.press('hi\r');

  // It did not start the work in the folder of the developer.
  await expect(screen.waitFor('Hello.')).resolves.not.toContain('Write the recipe');
  expect(shown).toContain('What should we make?');
});
