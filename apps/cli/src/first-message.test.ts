import { expect, setDefaultTimeout, test } from 'bun:test';

import { createDesk } from './desk.fixture.ts';

// Each test runs the real command in a terminal, also on a busy computer.
setDefaultTimeout(120_000);

const ENTER = '\r';

test('keeps a message that no model could read, and sends it with the next one', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([{ repeat: 'messages' }], ['--model', 'fake/nothing']);
  await screen.waitFor('What should we make?');
  await screen.press(`build a lamp${ENTER}`);
  await screen.waitFor('fake/nothing');
  await screen.waitFor('What is next?');

  await screen.press(`/model${ENTER}`);
  await screen.waitFor('Connect an account');
  await screen.press('scripted');
  await screen.waitUntilGone('Connect an account');
  await screen.press(ENTER);
  await screen.waitFor('from now on');
  await screen.press(`go on${ENTER}`);

  await expect(screen.waitFor('build a lamp', 2)).resolves.toContain('go on');
});

test('says once what is wrong with the file of the project, and the screen stays whole', async () => {
  const desk = await createDesk();
  await desk.file('.udon/config.yaml').write('jobs:\n  safety:\n    watch: true\n');
  await using screen = await desk.open([{ text: 'Here I am.' }]);
  await screen.waitFor('What should we make?');
  await screen.press(`hello${ENTER}`);

  const shown = await screen.waitFor('Here I am.');
  expect(shown).toContain('at jobs.safety.watch');
  expect(shown).not.toContain('Console');
});
