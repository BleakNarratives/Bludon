import { expect, setDefaultTimeout, test } from 'bun:test';
import { appendFile, readlink } from 'node:fs/promises';
import path from 'node:path';

import { getQuestion, git, open, read, run, write } from './shared-files.fixture.ts';

// These run many real processes, also on a busy computer.
setDefaultTimeout(120_000);

const SECRET = { '.env': 'SECRET', '.gitignore': '.env\nlogs/\n', 'deep/.env': 'SECRET' };

test.each(['echo > .gitignore', "echo '!.env' >> .gitignore", 'rm .gitignore'])(
  'keeps a private file private after the agent runs: %s',
  async (command) => {
    await using desk = await open(SECRET);

    await run(desk, command);
    await write(desk.mine, { 'logs/new': 'SECRET', 'sub/.env': 'SECRET' });
    await run(desk, 'true');
    await desk.restart();

    expect(Object.values(await read(desk.theirs))).not.toContain('SECRET');
    await expect(read(desk.mine)).resolves.toMatchObject({
      '.env': 'SECRET',
      'logs/new': 'SECRET',
    });
  },
);

test('keeps a .env private without a rule', async () => {
  await using desk = await open({ '.env': 'SECRET', 'a.ts': 'a', 'deep/.env': 'SECRET' });

  await expect(read(desk.theirs)).resolves.toStrictEqual({ 'a.ts': 'a' });
});

test('keeps a file private when the developer adds the rule during the job', async () => {
  await using desk = await open({ 'a.ts': 'a' });
  await write(desk.mine, { '.gitignore': 'keys\n' });
  await desk.sync.sync();

  await run(desk, 'rm .gitignore');
  await write(desk.mine, { keys: 'SECRET' });
  await desk.sync.sync();

  await expect(read(desk.theirs)).resolves.toStrictEqual({ 'a.ts': 'a' });
});

test('keeps a file private when the developer adds the rule in their own repository', async () => {
  await using desk = await open({ 'a.ts': 'a' }, async (mine) => {
    await git(mine, 'init', '-q');
  });

  await desk.restart(async () => {
    await appendFile(path.join(desk.mine, '.git/info/exclude'), 'keys\n');
    await write(desk.mine, { keys: 'SECRET' });
  });

  await expect(read(desk.theirs)).resolves.toStrictEqual({ 'a.ts': 'a' });
});

test('does not let the agent take the place of a private file', async () => {
  await using desk = await open({ '.gitignore': '.env\n' });

  await run(desk, 'rm .gitignore; echo fake > .env');

  expect(desk.sync.waiting().questions).toMatchObject([{ kind: 'in-the-way', path: '.env' }]);
  await expect(read(desk.mine)).resolves.toStrictEqual({});

  await desk.sync.answer(getQuestion(desk), Buffer.from('agreed'));
  await expect(read(desk.mine)).resolves.toStrictEqual({ '.env': 'agreed' });
});

test('sends a private file when the developer shares it', async () => {
  await using desk = await open({ ...SECRET, '.gitignore': '.env\n' });
  await write(desk.mine, { '.gitignore': '' });
  await desk.sync.sync();
  const before = await read(desk.theirs);

  await desk.sync.share('deep/');

  expect(before).toStrictEqual({ '.gitignore': '' });
  await expect(read(desk.theirs)).resolves.toStrictEqual({
    '.gitignore': '',
    'deep/.env': 'SECRET',
  });
});

test('asks before a link of the agent leads out of the project', async () => {
  await using desk = await open({ 'deep/a.ts': 'a' });

  await run(
    desk,
    'ln -s /etc/hosts one; ln -s ../../x deep/two; ln -s deep/../../x three; ln -s ../deep/a.ts deep/good',
  );

  expect(desk.sync.waiting().questions.map(({ kind, path: name }) => [kind, name])).toStrictEqual([
    ['link-outside', 'deep/two'],
    ['link-outside', 'one'],
    ['link-outside', 'three'],
  ]);
  await expect(readlink(path.join(desk.mine, 'deep/good'))).resolves.toBe('../deep/a.ts');
  await expect(readlink(path.join(desk.mine, 'one'))).rejects.toThrow('ENOENT');
});

test('keeps a rule of the own repository when the agent writes the first .gitignore', async () => {
  await using desk = await open({ 'a.ts': 'a' }, async (mine) => {
    await git(mine, 'init', '-q');
    await appendFile(path.join(mine, '.git/info/exclude'), 'keys\n');
  });

  await run(desk, "echo '!keys' > .gitignore");
  await write(desk.mine, { keys: 'SECRET' });
  await run(desk, 'true');

  expect(Object.values(await read(desk.theirs))).not.toContain('SECRET');
});

test.each([
  ['.gitignore', '!keys', ''],
  ['deep/.gitignore', '!keys', ''],
  // Git reads over one mark at the start of a file.
  ['deep/.gitignore', String.raw`\357\273\277!keys`, 'other\n'],
  ['deep/.gitignore', String.raw`\357\273\277\357\273\277!keys`, 'other\n'],
])(
  'does not let the agent undo a later rule of the developer in %s with %s',
  async (file, rule, more) => {
    await using desk = await open({ '.gitignore': '*.log\n!keep.log\n', 'deep/a.ts': 'a' });
    await run(desk, `printf '${rule}\\n' >> ${file}`);

    await appendFile(path.join(desk.mine, file), more);
    const rules = await Bun.file(path.join(desk.mine, '.gitignore')).text();
    await write(desk.mine, { '.gitignore': `keys\n${rules}` });
    await desk.sync.sync();
    await run(desk, `echo '!keys' >> deep/.gitignore`);
    await write(desk.mine, { 'deep/keep.log': 'wanted', 'deep/keys': 'SECRET' });
    await run(desk, 'true');

    const theirs = await read(desk.theirs);
    expect(Object.values(theirs)).not.toContain('SECRET');
    expect(theirs['deep/keep.log']).toBe('wanted');
  },
);

test('asks before a link of the agent leads into the repository of git', async () => {
  await using desk = await open({ 'deep/a.ts': 'a' });

  await run(desk, 'ln -s .git/hooks one; ln -s ../.GIT/config deep/two');

  expect(desk.sync.waiting().questions.map(({ path: name }) => name)).toStrictEqual([
    'deep/two',
    'one',
  ]);
});
