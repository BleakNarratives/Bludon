import { expect, setDefaultTimeout, test } from 'bun:test';
import { chmod, mkdir, readdir, rename, symlink } from 'node:fs/promises';
import path from 'node:path';

import { git, lines, open, read, run, waitForText, write } from './shared-files.fixture.ts';

// These run many real processes, also on a busy computer.
setDefaultTimeout(120_000);

test('fills the sandbox with the files of the developer', async () => {
  await using desk = await open({ 'a.ts': 'a', 'deep/ü b.ts': 'b' });

  await expect(read(desk.theirs)).resolves.toStrictEqual({ 'a.ts': 'a', 'deep/ü b.ts': 'b' });
});

test('a command sees a save made right before it, and its changes come back', async () => {
  await using desk = await open({ 'a.ts': 'old' });
  await write(desk.mine, { 'a.ts': 'new' });

  await expect(run(desk, 'cat a.ts; echo made > b.ts; rm a.ts')).resolves.toBe('new');

  await expect(read(desk.mine)).resolves.toStrictEqual({ 'b.ts': 'made\n' });
});

test('shows a save on the other side without a command', async () => {
  await using desk = await open({ 'a.ts': 'old' });

  await write(desk.mine, { 'a.ts': 'new' });

  await expect(waitForText(desk.theirs, 'a.ts', 'new')).resolves.toBeTrue();
});

test('shows what a long command changes while it still runs', async () => {
  await using desk = await open({ 'a.ts': 'a' });
  const running = run(desk, 'echo early > early; until [ -e stop ]; do sleep 0.1; done');

  const isShown = await waitForText(desk.mine, 'early', 'early\n');
  await write(desk.theirs, { stop: '' });
  await running;

  expect(isShown).toBeTrue();
});

test('follows a file into a renamed folder', async () => {
  await using desk = await open({ 'old/a.ts': lines(), 'old/b.ts': 'b' });
  await write(desk.theirs, { 'old/a.ts': lines({ 7: 'edited' }) });
  await rename(path.join(desk.mine, 'old'), path.join(desk.mine, 'new'));
  await desk.sync.sync();

  const files = { 'new/a.ts': lines({ 7: 'edited' }), 'new/b.ts': 'b' };
  await expect(read(desk.mine)).resolves.toStrictEqual(files);
  await expect(read(desk.theirs)).resolves.toStrictEqual(files);
});

test('takes in what changed while Udon was closed', async () => {
  await using desk = await open({ 'a.ts': lines(), 'b.ts': 'b' });

  await desk.restart(async () => {
    await write(desk.mine, { 'a.ts': lines({ 1: 'mine' }) });
    await write(desk.theirs, { 'a.ts': lines({ 40: 'theirs' }), 'b.ts': 'changed' });
  });

  const files = { 'a.ts': lines({ 1: 'mine', 40: 'theirs' }), 'b.ts': 'changed' };
  await expect(read(desk.mine)).resolves.toStrictEqual(files);
  await expect(read(desk.theirs)).resolves.toStrictEqual(files);
});

test('keeps the bytes and the right to run a file', async () => {
  await using desk = await open({ 'run.sh': '#!/bin/sh\r\necho ok\n' });
  await chmod(path.join(desk.mine, 'run.sh'), 0o755);
  await Bun.write(path.join(desk.mine, 'x.bin'), Uint8Array.from([0, 255, 13, 10]));

  await expect(run(desk, '[ -x run.sh ] && od -An -tx1 x.bin')).resolves.toMatch(
    /00\s+ff\s+0d\s+0a/u,
  );
  await expect(read(desk.theirs)).resolves.toMatchObject({ 'run.sh': '#!/bin/sh\r\necho ok\n' });
});

test('leaves ignored files where they are, and keeps those that git tracks', async () => {
  await using desk = await open(
    {
      '.env': 'SECRET',
      '.gitignore': '.env\nlogs/\n',
      'logs/kept': 'tracked',
      'logs/other': 'ignored',
    },
    async (mine) => {
      await git(mine, 'init', '-q');
      await Bun.write(path.join(mine, '.git/info/exclude'), 'private.txt\n');
      await write(mine, { 'private.txt': 'private' });
      await git(mine, 'add', '-f', 'logs/kept', '.gitignore');
      await git(mine, 'commit', '-qm', 'first');
    },
  );

  await expect(read(desk.theirs)).resolves.toStrictEqual({
    '.gitignore': '.env\nlogs/\n',
    'logs/kept': 'tracked',
  });
});

test('never replaces an ignored file of the developer', async () => {
  await using desk = await open({ '.env': 'SECRET', '.gitignore': '.env\n' });

  await run(desk, 'echo node_modules > .gitignore; echo fake > .env');

  await expect(read(desk.mine)).resolves.toMatchObject({ '.env': 'SECRET' });
  expect(Object.values(await read(desk.theirs))).not.toContain('SECRET');
  expect(desk.sync.waiting().questions).toMatchObject([{ kind: 'in-the-way', path: '.env' }]);
});

test('never replaces an ignored folder or link of the developer', async () => {
  await using desk = await open(
    { '.gitignore': 'build\nout\n', 'build/kept': 'KEPT' },
    async (mine) => {
      await symlink('build', path.join(mine, 'out'));
    },
  );

  await run(
    desk,
    'echo > .gitignore; echo made > build; mkdir out; echo made > out/a; echo free > free',
  );

  await expect(read(desk.mine)).resolves.toMatchObject({ 'build/kept': 'KEPT', free: 'free\n' });
  expect(desk.sync.waiting().questions).toMatchObject([{ path: 'build' }, { path: 'out/a' }]);
});

test('still syncs when the folder holds a repository without a commit', async () => {
  await using desk = await open({ 'a.ts': 'a' }, async (mine) => {
    await mkdir(path.join(mine, 'aa'));
    await git(path.join(mine, 'aa'), 'init', '-q');
  });
  await write(desk.mine, { 'b.ts': 'b' });
  await desk.sync.sync();

  await expect(read(desk.theirs)).resolves.toMatchObject({ 'a.ts': 'a', 'b.ts': 'b' });
});

test('does not touch the repository of the developer', async () => {
  await using desk = await open({ 'a.ts': 'a' }, async (mine) => {
    await git(mine, 'init', '-q');
    await git(mine, 'add', '-A');
    await git(mine, 'commit', '-qm', 'first');
  });
  const own = path.join(desk.mine, '.git');
  const list = async (): Promise<ReadonlySet<string>> =>
    new Set(await readdir(own, { recursive: true }));
  const before = await list();

  await run(desk, 'echo b > b.ts');

  await expect(list()).resolves.toStrictEqual(before);
});

test('ends equal when both sides save again and again', async () => {
  await using desk = await open({ 'a.ts': lines() });
  const work = [1, 2, 3, 4, 5, 6, 7, 8].map(async (step) => {
    await Bun.sleep(step * 60);
    await write(desk.mine, { [`mine-${step}`]: `${step}` });
    await write(desk.theirs, { [`theirs-${step}`]: `${step}` });
    await desk.sync.sync();
  });
  await Promise.all(work);
  await desk.sync.sync();

  const files = await read(desk.mine);
  expect(Object.keys(files)).toHaveLength(17);
  await expect(read(desk.theirs)).resolves.toStrictEqual(files);
});
