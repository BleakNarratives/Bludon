import { expect, setDefaultTimeout, test } from 'bun:test';

import { createDesk } from './desk.fixture.ts';

// Each test runs the real command, also on a busy computer.
setDefaultTimeout(120_000);

const COLOR = 'Which color has the lamp?';
const SIZE = 'How large is the lamp?';
const LOOK = { args: { questions: [COLOR, SIZE] }, tool: 'look' };

test('gives the agent the answers of the readers, and not the files that they read', async () => {
  const desk = await createDesk();
  await desk.file('lamp.ts').write('// A long story about lamps.\nconst color = "green";\n');

  const { text } = await desk.run(
    ['run', 'plan a lamp'],
    [
      LOOK,
      { does: { args: { path: 'lamp.ts' }, tool: 'read' }, part: COLOR },
      { does: { text: 'Green, lamp.ts:2' }, part: COLOR },
      { does: { text: 'The files do not say it.' }, part: SIZE },
      { repeat: 'results' },
    ],
  );

  expect(text).toContain('Green, lamp.ts:2');
  expect(text).toContain('The files do not say it.');
  expect(text).not.toContain('A long story');
});

test('a reader cannot change a file', async () => {
  const desk = await createDesk();

  await desk.run(
    ['run', 'plan a lamp'],
    [
      { args: { questions: [COLOR] }, tool: 'look' },
      { does: { args: { content: 'red', path: 'lamp.ts' }, tool: 'write' }, part: COLOR },
      { does: { text: 'Red.' }, part: COLOR },
      { text: 'Ok' },
    ],
  );

  await expect(desk.file('lamp.ts').exists()).resolves.toBe(false);
});

test('one reader that fails leaves the other answers', async () => {
  const desk = await createDesk();

  // The second reader has no answer in the script, so its model fails.
  const { text } = await desk.run(
    ['run', 'plan a lamp'],
    [LOOK, { does: { text: 'Green.' }, part: COLOR }, { repeat: 'results' }],
  );

  expect(text).toContain('Green.');
  expect(text).toContain('No answer:');
});
