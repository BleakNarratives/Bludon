import { expect, setDefaultTimeout, test } from 'bun:test';
import { symlink } from 'node:fs/promises';
import path from 'node:path';

import { createDesk } from './desk.fixture.ts';
import type { Desk } from './desk.fixture.ts';

// Each test runs the real command, also on a busy computer.
setDefaultTimeout(120_000);

const COLOR = 'Which color has the lamp?';
const SIZE = 'How large is the lamp?';
/** What a reader can try to change a file. */
const CHANGES: Extract<Parameters<Desk['run']>[1][number], { tool: string }>[] = [
  { args: { command: 'echo red > made.txt' }, tool: 'bash' },
  { args: { content: 'red', path: 'made.txt' }, tool: 'write' },
  { args: { find: [{ pattern: "x'; echo red > made.txt; '" }] }, tool: 'search' },
];
const LOOK = { args: { questions: [COLOR, SIZE] }, tool: 'look' };

test('gives the agent the answers of the readers, and not the files that they read', async () => {
  const desk = await createDesk();
  await desk.file('lamp.ts').write('// A long story about lamps.\nconst color = "green";\n');

  const { text } = await desk.run(
    ['run', 'plan a lamp'],
    [
      LOOK,
      { does: { args: { read: [{ file: 'lamp.ts' }] }, tool: 'search' }, part: COLOR },
      { does: { text: 'Green, lamp.ts:2' }, part: COLOR },
      { does: { text: 'The files do not say it.' }, part: SIZE },
      { repeat: 'results' },
    ],
  );

  expect(text).toContain('Green, lamp.ts:2');
  expect(text).toContain('The files do not say it.');
  expect(text).not.toContain('A long story');
});

test.each(CHANGES)('a reader cannot change a file, way %#', async (step) => {
  const desk = await createDesk();

  await desk.run(
    ['run', 'plan a lamp'],
    [
      { args: { questions: [COLOR] }, tool: 'look' },
      { does: step, part: COLOR },
      { does: { text: 'Red.' }, part: COLOR },
      { text: 'Ok' },
    ],
  );

  await expect(desk.file('made.txt').exists()).resolves.toBe(false);
});

test('a reader finds, lists and reads files of the project, and no others', async () => {
  const desk = await createDesk();
  await desk.file('src/lamp.ts').write('const color = "green";\nconst size = 3;\n');
  await Bun.write(path.join(desk.home, 'private.txt'), 'my secret');
  await symlink(path.join(desk.home, 'private.txt'), path.join(desk.repo, 'link.txt'));

  const { text } = await desk.run(
    ['run', 'plan a lamp'],
    [
      { args: { questions: [COLOR] }, tool: 'look' },
      {
        does: {
          args: {
            find: [{ pattern: 'color|secret' }],
            list: ['*.ts'],
            read: [{ file: 'src/lamp.ts', from: 2 }, { file: 'link.txt' }],
          },
          tool: 'search',
        },
        part: COLOR,
      },
      { does: { repeat: 'results' }, part: COLOR },
      { repeat: 'results' },
    ],
  );

  expect(text).toContain('src/lamp.ts:1:const color = "green";');
  expect(text).toContain('2: const size = 3;');
  expect(text).toContain('This file is not in the project.');
  expect(text).not.toContain('my secret');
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

test('shows what a search looks at', async () => {
  const desk = await createDesk();
  await desk.file('lamp.ts').write('const color = "green";\n');

  const { events } = await desk.run(
    ['run', 'plan a lamp'],
    [
      {
        args: { find: [{ pattern: 'color' }], list: ['*.ts'], read: [{ file: 'lamp.ts' }] },
        tool: 'search',
      },
      { text: 'Ok' },
    ],
  );

  const started = events.find(({ type }) => type === 'tool_started');
  expect(started).toMatchObject({ target: 'color · *.ts · lamp.ts', tool: 'search' });
});
