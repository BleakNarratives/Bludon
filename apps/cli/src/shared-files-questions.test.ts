import { expect, setDefaultTimeout, test } from 'bun:test';
import { rename, rm } from 'node:fs/promises';
import path from 'node:path';

import { getQuestion, git, lines, open, read, run, toText, write } from './shared-files.fixture.ts';
import type { Desk } from './shared-files.fixture.ts';

// These run many real processes, also on a busy computer.
setDefaultTimeout(120_000);

const FILES = 30;

test('merges changes in different lines of one file', async () => {
  await using desk = await open({ 'a.ts': lines() });
  await write(desk.theirs, { 'a.ts': lines({ 30: 'theirs' }) });

  await write(desk.mine, { 'a.ts': lines({ 2: 'mine' }) });
  await desk.sync.sync();

  const both = { 'a.ts': lines({ 2: 'mine', 30: 'theirs' }) };
  await expect(read(desk.mine)).resolves.toStrictEqual(both);
  await expect(read(desk.theirs)).resolves.toStrictEqual(both);
});

test('asks when both sides change the same line, and each keeps its text', async () => {
  await using desk = await open({ 'a.ts': lines(), 'b.ts': 'b' });
  await write(desk.theirs, { 'a.ts': lines({ 5: '77' }) });
  await write(desk.mine, { 'a.ts': lines({ 5: '50' }), 'b.ts': 'free' });
  await desk.sync.sync();

  const [mine, theirs] = await Promise.all([read(desk.mine), read(desk.theirs)]);
  expect(desk.sync.waiting().questions).toMatchObject([{ kind: 'same-lines', path: 'a.ts' }]);
  expect(new Set([mine['a.ts'], theirs['a.ts']])).toStrictEqual(
    new Set([lines({ 5: '50' }), lines({ 5: '77' })]),
  );
  expect(theirs['b.ts']).toBe('free');
});

test('keeps the work on a file with a question on its own side', async () => {
  await using desk = await open({ 'a.ts': lines(), 'b.ts': 'b' });
  await run(desk, "sed -i.bak 's/^line 10$/agent/' a.ts; rm a.ts.bak");
  await write(desk.mine, { 'a.ts': lines({ 20: 'person' }) });
  await desk.sync.sync();

  await write(desk.mine, { 'a.ts': lines({ 20: 'person', 21: 'more' }), 'b.ts': 'free' });
  await desk.sync.sync();

  const { mine } = await desk.sync.read(getQuestion(desk));
  expect(toText(mine)).toBe(lines({ 20: 'person', 21: 'more' }));
  await expect(read(desk.mine)).resolves.toMatchObject({ 'a.ts': toText(mine) });
  await expect(read(desk.theirs)).resolves.toStrictEqual({
    'a.ts': lines({ 10: 'agent' }),
    'b.ts': 'free',
  });
});

test('keeps a question after a restart, and gives the answer to both sides', async () => {
  await using desk = await open({ 'a.ts': lines() });
  await write(desk.theirs, { 'a.ts': lines({ 5: '77' }) });
  await write(desk.mine, { 'a.ts': lines({ 5: '50' }) });
  await desk.sync.sync();
  const question = getQuestion(desk);

  await desk.restart();
  expect(desk.sync.waiting().questions).toStrictEqual([question]);
  await desk.sync.answer(question, Buffer.from(lines({ 5: '127' })));

  expect(desk.sync.waiting().questions).toHaveLength(0);
  await expect(read(desk.mine)).resolves.toStrictEqual({ 'a.ts': lines({ 5: '127' }) });
  await expect(read(desk.theirs)).resolves.toStrictEqual({ 'a.ts': lines({ 5: '127' }) });
});

test('asks when an editor saves an old text over a newer one', async () => {
  await using desk = await open({ 'a.ts': lines() });
  await run(desk, "sed -i.bak 's/^line 10$/agent/' a.ts; rm a.ts.bak");

  await write(desk.mine, { 'a.ts': lines({ 20: 'person' }) });
  await desk.sync.sync();

  expect(desk.sync.waiting().questions).toMatchObject([{ kind: 'old-text', path: 'a.ts' }]);
  await expect(read(desk.theirs)).resolves.toStrictEqual({ 'a.ts': lines({ 10: 'agent' }) });
  const versions = await desk.sync.read(getQuestion(desk));
  expect(toText(versions.mine)).toBe(lines({ 20: 'person' }));
  expect(toText(versions.theirs)).toBe(lines({ 10: 'agent' }));
});

test('does not ask when a person takes back an own change', async () => {
  await using desk = await open({ 'a.ts': lines() });
  await run(desk, "sed -i.bak 's/^line 10$/agent/' a.ts; rm a.ts.bak");
  await write(desk.mine, { 'a.ts': lines({ 10: 'agent', 20: 'x', 21: 'y', 22: 'z' }) });
  await desk.sync.sync();

  await write(desk.mine, { 'a.ts': lines({ 10: 'agent' }) });
  await desk.sync.sync();

  expect(desk.sync.waiting().questions).toHaveLength(0);
  await expect(read(desk.theirs)).resolves.toStrictEqual({ 'a.ts': lines({ 10: 'agent' }) });
});

test('keeps both when two sides create the same file', async () => {
  await using desk = await open({ 'a.ts': 'a' });
  await write(desk.theirs, { 'new.ts': 'theirs' });
  await write(desk.mine, { 'new.ts': 'mine' });
  await desk.sync.sync();

  const files = await read(desk.mine);
  expect(Object.keys(files)).toHaveLength(3);
  expect(new Set(Object.values(files))).toStrictEqual(new Set(['a', 'mine', 'theirs']));
  await expect(read(desk.theirs)).resolves.toStrictEqual(files);
});

test('asks when one side deletes what the other changes', async () => {
  await using desk = await open({ 'a.ts': lines() });
  await rm(path.join(desk.theirs, 'a.ts'));
  await write(desk.mine, { 'a.ts': lines({ 3: 'mine' }) });
  await desk.sync.sync();

  expect(desk.sync.waiting().questions).toMatchObject([{ kind: 'deleted', path: 'a.ts' }]);
  await expect(read(desk.mine)).resolves.toStrictEqual({ 'a.ts': lines({ 3: 'mine' }) });
  await expect(read(desk.theirs)).resolves.toStrictEqual({});

  await desk.sync.answer(getQuestion(desk), null);
  await expect(read(desk.mine)).resolves.toStrictEqual({});
});

test('loses no text when a renamed file has a change in the same line', async () => {
  await using desk = await open({ 'a.ts': lines() });
  await write(desk.theirs, { 'a.ts': lines({ 7: 'theirs' }) });
  await rename(path.join(desk.mine, 'a.ts'), path.join(desk.mine, 'b.ts'));
  await write(desk.mine, { 'b.ts': lines({ 7: 'mine' }) });
  await desk.sync.sync();

  const { mine, theirs } = await desk.sync.read(getQuestion(desk));
  expect(new Set([toText(mine), toText(theirs)])).toStrictEqual(
    new Set([lines({ 7: 'mine' }), lines({ 7: 'theirs' })]),
  );
});

test('asks before many files go, and one answer brings all of them back', async () => {
  await using desk = await open({ ...many(), 'a.ts': 'a', 'b.ts': 'b' });
  await run(desk, 'rm -rf src b.ts && echo new > a.ts');

  const all = { ...many(), 'a.ts': 'new\n', 'b.ts': 'b' };
  await expect(read(desk.mine)).resolves.toStrictEqual(all);
  await expect(read(desk.theirs)).resolves.toStrictEqual({ 'a.ts': 'new\n' });

  await desk.restart();
  await desk.sync.answerDeleted(waiting(desk), false);
  expect(desk.sync.waiting().questions).toHaveLength(0);
  await expect(readBoth(desk)).resolves.toStrictEqual([all, all]);
});

test('deletes many files after a yes, and keeps the work of the person until then', async () => {
  await using desk = await open({ ...many(), 'a.ts': 'a' });
  await run(desk, 'rm -rf src');
  await write(desk.mine, { 'src/1.ts': 'mine' });
  await desk.sync.sync();
  await expect(read(desk.mine)).resolves.toStrictEqual({ ...many({ 1: 'mine' }), 'a.ts': 'a' });

  await desk.sync.answerDeleted(waiting(desk), true);
  await expect(readBoth(desk)).resolves.toStrictEqual([{ 'a.ts': 'a' }, { 'a.ts': 'a' }]);
});

test('takes a yes only for the many files that the person saw', async () => {
  await using desk = await open({ ...many(), 'a.ts': 'a', 'b.ts': 'b' });
  await run(desk, 'rm -rf src');
  const seen = waiting(desk);
  await run(desk, 'rm b.ts');

  await desk.sync.answerDeleted(seen, true);
  expect(waiting(desk)).toStrictEqual(['b.ts']);
  await expect(readBoth(desk)).resolves.toStrictEqual([
    { 'a.ts': 'a', 'b.ts': 'b' },
    { 'a.ts': 'a' },
  ]);
});

test('counts the files together when a slow command deletes them in steps', async () => {
  await using desk = await open({ ...many(), 'a.ts': 'a' });
  await run(desk, 'rm src/1?.ts');
  expect(waiting(desk)).toHaveLength(0);

  await run(desk, 'rm -rf src');
  expect(waiting(desk)).toHaveLength(FILES - 10);
});

test('keeps many files that a commit of the agent deletes', async () => {
  const files = { ...many(), 'a.ts': 'a' };
  await using desk = await open(files, async (mine) => {
    await git(mine, 'init', '--quiet');
    await git(mine, 'add', '.');
    await git(mine, 'commit', '--quiet', '--message', 'Start');
  });
  await run(
    desk,
    'git rm -rq src && git -c user.name=Agent -c user.email=agent@example.com commit -qm "Clean up"',
  );

  expect(desk.sync.waiting().questions).toHaveLength(FILES);
  await expect(readBoth(desk)).resolves.toStrictEqual([files, { 'a.ts': 'a' }]);
});

test('asks when a small project loses half of its files, but not for two of five', async () => {
  const left = { 'c.ts': 'c', 'd.ts': 'd', 'e.ts': 'e' };
  await using desk = await open({ ...left, 'a.ts': 'a', 'b.ts': 'b' });
  await run(desk, 'rm a.ts b.ts');
  await expect(readBoth(desk)).resolves.toStrictEqual([left, left]);

  await run(desk, 'rm *.ts');
  await expect(readBoth(desk)).resolves.toStrictEqual([left, {}]);
});

test('does not ask when many files only move', async () => {
  await using desk = await open({ ...many({ 3: lines() }), 'a.ts': 'a' });
  await run(desk, 'mv src lib && echo more >> lib/3.ts');

  expect(desk.sync.waiting().questions).toHaveLength(0);
  const files = await read(desk.mine);
  expect(Object.keys(files)).toHaveLength(FILES + 1);
  expect(files).toMatchObject({ 'lib/2.ts': '2', 'lib/3.ts': `${lines()}more\n` });
});

test('asks no longer when a tool writes the many files again', async () => {
  await using desk = await open({ ...many(), 'a.ts': 'a' });
  await run(desk, 'rm -rf src');
  expect(desk.sync.waiting().questions).toHaveLength(FILES);

  await write(desk.theirs, many({ 4: 'other' }));
  await desk.sync.sync();
  await desk.restart();
  expect(desk.sync.waiting().questions).toHaveLength(0);
  const all = { ...many({ 4: 'other' }), 'a.ts': 'a' };
  await expect(readBoth(desk)).resolves.toStrictEqual([all, all]);
});

test('lets a person delete many files without a question', async () => {
  await using desk = await open({ ...many(), 'a.ts': 'a' });
  await rm(path.join(desk.mine, 'src'), { recursive: true });
  await desk.sync.sync();

  await expect(readBoth(desk)).resolves.toStrictEqual([{ 'a.ts': 'a' }, { 'a.ts': 'a' }]);
});

type Files = Readonly<Record<string, string>>;

function many(changes: Readonly<Record<number, string>> = {}): Files {
  return Object.fromEntries(
    Array.from({ length: FILES }, (...[, index]) => [
      `src/${index}.ts`,
      changes[index] ?? String(index),
    ]),
  );
}

function waiting({ sync }: Desk): readonly string[] {
  return sync.waiting().questions.map((question) => question.path);
}

async function readBoth({ mine, theirs }: Desk): Promise<readonly Files[]> {
  return Promise.all([read(mine), read(theirs)]);
}
