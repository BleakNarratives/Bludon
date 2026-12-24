import { expect, setDefaultTimeout, test } from 'bun:test';
import { rename, rm } from 'node:fs/promises';
import path from 'node:path';

import { getQuestion, lines, open, read, run, toText, write } from './shared-files.fixture.ts';

// These run many real processes, also on a busy computer.
setDefaultTimeout(120_000);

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
