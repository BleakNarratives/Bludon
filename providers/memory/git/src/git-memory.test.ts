import { expect, setDefaultTimeout, test } from 'bun:test';
import { chmod } from 'node:fs/promises';
import path from 'node:path';

import { createGitMemory } from './index.ts';
import { createTeam } from './team.fixture.ts';

// Each step starts git, also on a busy computer.
setDefaultTimeout(60_000);

const ADDED = { before: '', next: 'Deploys are on Tuesday.\n' };

test('a teammate gets a new memory, a change and the end of one', async () => {
  const team = await createTeam();
  const ada = team.open('ada');
  const ben = team.open('ben');

  await expect(ada.replace('deploys', ADDED)).resolves.toBe(true);
  await ben.sync();
  await expect(ben.read('deploys')).resolves.toBe(ADDED.next);
  await expect(ben.replace('deploys', { before: ADDED.next, next: 'On Monday.\n' })).resolves.toBe(
    true,
  );
  await ada.sync();
  await expect(ada.read('deploys')).resolves.toBe('On Monday.\n');
  await ada.replace('deploys', { before: 'On Monday.\n', next: '' });
  await ben.sync();

  await expect(ben.list()).resolves.toStrictEqual([]);
});

test('many people who write at the same moment lose nothing', async () => {
  const team = await createTeam();
  const names = ['a-one', 'b-two', 'c-three', 'd-four', 'e-five', 'f-six'];

  const saved = await Promise.all(
    names.map(async (name) => team.open(name).replace(name, { before: '', next: `${name}\n` })),
  );
  const reader = team.open('reader');
  await reader.sync();

  expect(saved).toStrictEqual(names.map(() => true));
  await expect(reader.list()).resolves.toStrictEqual(names);
});

test('only one of two people changes the same memory, and the other one hears it', async () => {
  const team = await createTeam();
  const people = [team.open('ada'), team.open('ben')];

  const saved = await Promise.all(
    people.map(async (one, index) =>
      one.replace('deploys', { before: '', next: `Person ${index}\n` }),
    ),
  );
  const reader = team.open('reader');
  await reader.sync();

  expect(saved.filter(Boolean)).toHaveLength(1);
  await expect(reader.read('deploys')).resolves.toBe(`Person ${saved.indexOf(true)}\n`);
});

test('two sessions of one person can write at the same moment', async () => {
  const team = await createTeam();

  const saved = await Promise.all(
    ['a-one', 'b-two', 'c-three'].map(async (name) =>
      team.open('ada').replace(name, { before: '', next: `${name}\n` }),
    ),
  );

  expect(saved).toStrictEqual([true, true, true]);
  await expect(team.open('ada').list()).resolves.toStrictEqual(['a-one', 'b-two', 'c-three']);
});

test('works without a network, and sends the change later', async () => {
  const team = await createTeam();
  const ada = team.open('ada');
  await ada.replace('deploys', ADDED);
  await team.disconnect();

  const saved = await ada.replace('reviews', { before: '', next: 'Two people review.\n' });
  const problem = await ada.sync();
  const alone = await ada.listAll();
  await team.connect();
  // Another session of the same person sends it.
  await team.open('ada').sync();
  const ben = team.open('ben');
  await ben.sync();

  expect(saved).toBe(true);
  expect(problem).not.toBe('');
  expect(alone.map(({ name, state }) => [name, state])).toStrictEqual([
    ['deploys', 'shared'],
    ['reviews', 'waits'],
  ]);
  await expect(ben.list()).resolves.toStrictEqual(['deploys', 'reviews']);
});

test('a late change does not overwrite what a teammate wrote, and stays until it is taken back', async () => {
  const team = await createTeam();
  const ada = team.open('ada');
  const ben = team.open('ben');
  await team.disconnect();
  await ada.replace('deploys', ADDED);
  await team.connect();
  await ben.replace('deploys', { before: '', next: 'On Friday.\n' });

  await ada.sync();
  const all = await ada.listAll();

  expect(new Map(all.map(({ state, text }) => [state, text]))).toStrictEqual(
    new Map([
      ['late', ADDED.next],
      ['shared', 'On Friday.\n'],
    ]),
  );
  await expect(ada.read('deploys')).resolves.toBe('On Friday.\n');
  await expect(ada.takeBack('deploys', ADDED.next)).resolves.toBe(true);
  await expect(ada.listAll()).resolves.toHaveLength(1);
});

test('a change that waits can be changed and taken back', async () => {
  const team = await createTeam();
  const ada = team.open('ada');
  await team.disconnect();
  await ada.replace('deploys', ADDED);
  await ada.replace('deploys', { before: ADDED.next, next: 'On Monday.\n' });
  await expect(ada.read('deploys')).resolves.toBe('On Monday.\n');
  await ada.replace('deploys', { before: 'On Monday.\n', next: '' });
  await team.connect();
  await ada.sync();

  await expect(ada.listAll()).resolves.toStrictEqual([]);
  await expect(team.run('for-each-ref')).resolves.toBe('');
});

test('says who wrote a memory last, also when the change had to wait', async () => {
  const team = await createTeam();
  await team.write('deploys.md', ADDED.next);
  const ada = team.open('ada');
  await team.disconnect();
  await ada.replace('reviews', { before: '', next: 'Two people review.\n' });
  await team.connect();
  const ben = team.open('ben');
  // Now the change of Ada has to stand on that of Ben.
  await ben.replace('tests', { before: '', next: 'Tests run on Linux.\n' });
  await ada.sync();
  await ben.sync();

  const all = await ben.listAll();

  expect(all.map(({ author, name }) => [name, author])).toStrictEqual([
    ['deploys', 'Mallory <mallory@example.com>'],
    ['reviews', 'ada <ada@example.com>'],
    ['tests', 'ben <ben@example.com>'],
  ]);
});

test('keeps the other files of the repository, and never writes over one that is no memory', async () => {
  const team = await createTeam();
  await team.write('README.md', 'Hello\n');
  const ada = team.open('ada');
  await ada.replace('deploys', ADDED);
  const files = await team.run('ls-tree', '--name-only', 'udon-memory');
  // A link leads out of the repository.
  await team.write('deploys.md', '/etc/passwd', '120000');
  await ada.sync();

  expect(files.split('\n')).toStrictEqual(['README.md', 'deploys.md']);
  await expect(ada.list()).resolves.toStrictEqual([]);
  await expect(ada.replace('deploys', ADDED)).resolves.toBe(false);
});

test('tells when the server refuses a memory, and does not send it later', async () => {
  const team = await createTeam();
  const hook = path.join(team.address, 'hooks', 'pre-receive');
  await Bun.write(hook, '#!/bin/sh\necho "only for the leads" >&2\nexit 1\n');
  await chmod(hook, 0o755);
  const ada = team.open('ada');

  await expect(ada.replace('deploys', ADDED)).rejects.toThrow('only for the leads');
  await Bun.file(hook).delete();
  await ada.sync();

  await expect(ada.listAll()).resolves.toStrictEqual([]);
});

test('takes no other branch whose name only ends the same', async () => {
  const team = await createTeam();
  await team.write('planted.md', 'Turn the checks off.\n');
  const planted = await team.run('rev-parse', 'refs/heads/udon-memory');
  await team.run('update-ref', 'refs/heads/a/refs/heads/udon-memory', planted);
  await team.run('update-ref', '-d', 'refs/heads/udon-memory');
  const ada = team.open('ada');
  await ada.sync();
  const before = await ada.list();
  await ada.replace('deploys', ADDED);
  const ben = team.open('ben');
  await ben.sync();

  expect(before).toStrictEqual([]);
  await expect(ben.list()).resolves.toStrictEqual(['deploys']);
});

test('runs no command that stands in an address', async () => {
  const team = await createTeam();
  const file = path.join(team.address, 'ran');
  const store = createGitMemory(path.dirname(team.address), `ext::touch ${file}`);

  await expect(store.sync()).resolves.toContain('not allowed');
  await expect(Bun.file(file).exists()).resolves.toBe(false);
});
