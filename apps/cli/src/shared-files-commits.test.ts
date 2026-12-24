import { expect, setDefaultTimeout, test } from 'bun:test';
import path from 'node:path';

import { ask, git, lines, open, read, run, write } from './shared-files.fixture.ts';
import type { Desk } from './shared-files.fixture.ts';

// These run many real processes, also on a busy computer.
setDefaultTimeout(120_000);

const COMMIT = 'git add -A && git commit -qm';

async function openRepository(): Promise<Desk> {
  return open({ '.gitignore': 'x\n', 'a.ts': lines() }, async (mine) => {
    await git(mine, 'init', '-q', '-b', 'main');
    await git(mine, 'config', 'user.name', 'Dev');
    await git(mine, 'config', 'user.email', 'dev@example.com');
    await git(mine, 'add', '-A');
    await git(mine, 'commit', '-qm', 'first');
    await write(mine, { 'b.ts': 'b' });
    await git(mine, 'add', '-A');
    await git(mine, 'commit', '-qm', 'second');
  });
}

async function log(folder: string): Promise<string> {
  return ask(folder, 'log', '--format=%s by %an', 'HEAD');
}

test('gives the agent the branch, the history and a clean status', async () => {
  await using desk = await openRepository();

  const output = await run(desk, 'git log --format=%s; git branch --show-current; git status -s');

  expect(output).toBe('second\nfirst\nmain\n');
});

test('brings a commit of the agent to the developer', async () => {
  await using desk = await openRepository();
  await write(desk.mine, { 'draft.ts': 'not ready' });
  await git(desk.mine, 'add', 'draft.ts');

  await run(
    desk,
    `echo c > c.ts; git add c.ts && git commit -qm third && git commit -q --amend -m better`,
  );

  await expect(log(desk.mine)).resolves.toBe('better by Dev (Udon)\nsecond by Dev\nfirst by Dev');
  await expect(ask(desk.mine, 'status', '--short')).resolves.toBe('A  draft.ts');
  await expect(ask(desk.mine, 'fsck')).resolves.toBe('');
});

test('brings a commit of the developer to the agent', async () => {
  await using desk = await openRepository();
  await write(desk.mine, { 'c.ts': 'c' });
  await git(desk.mine, 'add', '-A');
  await git(desk.mine, 'commit', '-qm', 'third');

  await expect(run(desk, 'git log -1 --format=%s; git status -s')).resolves.toBe('third\n');
});

test('follows the agent to a new branch, also after a restart', async () => {
  await using desk = await openRepository();
  await desk.restart();

  await run(desk, `git switch -qc fix/it; echo c > c.ts; ${COMMIT} third`);

  await expect(ask(desk.mine, 'branch', '--show-current')).resolves.toBe('fix/it');
  await expect(ask(desk.mine, 'log', '-1', '--format=%s', 'main')).resolves.toBe('second');
  await expect(ask(desk.mine, 'status', '--short')).resolves.toBe('');
});

test('moves no branch when both sides made a commit, and goes on after a merge', async () => {
  await using desk = await openRepository();
  await run(desk, 'true');
  await Bun.write(path.join(desk.theirs, 'agent.ts'), 'agent');
  await git(desk.theirs, 'add', '-A');
  await git(desk.theirs, 'commit', '-qm', 'agent');
  await git(desk.mine, 'commit', '-qm', 'person', '--allow-empty');
  await desk.sync.sync();

  const isApart = desk.sync.waiting().areCommitsApart;
  const own = await log(desk.mine);
  await git(desk.mine, 'add', '-A');
  await git(desk.mine, 'commit', '-qm', 'keep');
  await git(desk.mine, 'merge', '-q', '-m', 'both', 'refs/udon/agent');
  await run(desk, 'true');

  expect([isApart, desk.sync.waiting().areCommitsApart]).toStrictEqual([true, false]);
  expect(own).toBe('person by Dev\nsecond by Dev\nfirst by Dev');
  await expect(log(desk.theirs)).resolves.toStartWith('both by Dev');
});

test('leaves alone what the developer staged in the same file', async () => {
  await using desk = await openRepository();
  await write(desk.mine, { 'b.ts': 'staged' });
  await git(desk.mine, 'add', 'b.ts');

  await run(desk, 'echo agent > b.ts; git commit -qam third');
  const staged = await ask(desk.mine, 'show', ':b.ts');
  const isApart = desk.sync.waiting().areCommitsApart;
  await git(desk.mine, 'reset', '-q');
  await run(desk, 'true');

  expect([staged, isApart]).toStrictEqual(['staged', true]);
  await expect(ask(desk.mine, 'log', '-1', '--format=%s')).resolves.toBe('third');
});

test('runs no hook that the agent wrote on the computer of the developer', async () => {
  await using desk = await openRepository();
  await git(desk.mine, 'config', 'core.hooksPath', 'hooks');
  const hooks = ['reference-transaction', 'post-index-change', 'post-checkout'];
  const escaped = path.join(desk.mine, '..', 'escaped');

  await run(
    desk,
    `mkdir hooks; for hook in ${hooks.join(' ')}; do printf '#!/bin/sh\\ntouch "${escaped}"\\n' > hooks/$hook; done; chmod +x hooks/*; ${COMMIT} third`,
  );
  await run(desk, `echo c > c.ts; ${COMMIT} fourth`);

  await expect(ask(desk.mine, 'log', '-1', '--format=%s')).resolves.toBe('fourth');
  await expect(Bun.file(escaped).exists()).resolves.toBeFalse();
});

test('does not take files of the agent for a repository of the developer', async () => {
  await using desk = await open({ 'a.ts': 'a' });

  await run(
    desk,
    'git init -q --bare bare; cp -R bare/. .; rm -r bare; echo "ref: refs/heads/main" > HEAD; mkdir -p refs objects; touch refs/keep objects/keep',
  );
  await run(desk, `${COMMIT} first`);

  await expect(read(desk.mine)).resolves.toMatchObject({ 'a.ts': 'a', 'objects/keep': '' });
  await expect(Bun.file(path.join(desk.mine, 'refs/udon/agent')).exists()).resolves.toBeFalse();
});

test('does not let the agent rewrite a commit of the developer', async () => {
  await using desk = await openRepository();

  await run(desk, 'git commit -q --amend -m rewritten');

  expect(desk.sync.waiting().areCommitsApart).toBeTrue();
  await expect(log(desk.mine)).resolves.toBe('second by Dev\nfirst by Dev');
});

test('syncs the files of a folder that has no repository', async () => {
  await using desk = await open({ 'a.ts': 'a' });

  await run(desk, 'echo b > b.ts');

  await expect(read(desk.mine)).resolves.toStrictEqual({ 'a.ts': 'a', 'b.ts': 'b\n' });
});

test.each([
  ['a private file', 'echo fake > x; git add -f x'],
  [
    'a private file that is gone again',
    'echo fake > x; git add -f x; git commit -qm one; git rm -qf x',
  ],
  ['a link that leads out', 'ln -s /etc/hosts out; git add out'],
])('moves no branch for a commit with %s, until the agent takes it back', async (...[, add]) => {
  await using desk = await openRepository();

  await run(desk, `${add}; git commit -qm bad`);
  const { areCommitsUnsafe } = desk.sync.waiting();
  const held = await log(desk.mine);
  await run(
    desk,
    'rm -f x out; git reset -q --hard "$(git log --format=%H --grep=second)"; echo c > c.ts; git add c.ts; git commit -qm good',
  );

  expect(areCommitsUnsafe).toBe(true);
  expect(held).toBe('second by Dev\nfirst by Dev');
  await expect(log(desk.mine)).resolves.toMatch(/^good by Dev \(Udon\)\nsecond/u);
  expect(desk.sync.waiting().areCommitsUnsafe).toBe(false);
});
