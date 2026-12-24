import { Database } from 'bun:sqlite';
import { describe, expect, it, setDefaultTimeout } from 'bun:test';
import { exists, readdir } from 'node:fs/promises';
import path from 'node:path';

import { createDesk } from './desk.fixture.ts';
import type { Desk } from './desk.fixture.ts';
import { git } from './shared-files.fixture.ts';

// Each test runs several sessions with the real command, also on a busy computer.
setDefaultTimeout(120_000);

const ENTER = '\r';
const DOWN = '\u001B[B';
const LOCAL = ['--sandbox', 'local:folder'] as const;
const DAY_MS = 86_400_000;

describe('cleaning up', () => {
  it('deletes an old sandbox, and the session goes on with its files', async () => {
    const desk = await createDesk();
    await work(desk, 'echo made > made.txt');
    makeOld(desk, 8);

    await openUntil(desk, 'sandboxes', 0);
    const { text } = await desk.run(
      ['resume', 'is it there?'],
      [{ args: { command: 'cat made.txt' }, tool: 'bash' }, { repeat: 'results' }],
    );

    expect(text).toContain('made');
    await expect(desk.file('made.txt').text()).resolves.toBe('made\n');
  });

  it('deletes an old sandbox after the developer went to another branch', async () => {
    const desk = await createDesk();
    await commitAll(desk.repo);
    await work(desk, 'true');
    await git(desk.repo, 'checkout', '-q', '-b', 'next');
    await git(desk.repo, 'commit', '-q', '--allow-empty', '-m', 'next');
    await desk.run(['resume', 'again'], [{ text: 'Ok' }]);
    makeOld(desk, 8);

    await openUntil(desk, 'sandboxes', 0);

    await expect(list(desk, 'sandboxes')).resolves.toHaveLength(0);
  });

  it('keeps a sandbox that somebody used a few days ago', async () => {
    const desk = await createDesk();
    await work(desk, 'true');
    makeOld(desk, 6);
    await work(desk, 'true');
    makeOldest(desk, 8);

    await openUntil(desk, 'sandboxes', 1);

    await expect(list(desk, 'sandboxes')).resolves.toHaveLength(1);
  });

  it.each([
    [
      'a file from after a crash',
      async (box: string) => Bun.write(path.join(box, 'late.txt'), '1'),
    ],
    [
      'a commit on another branch',
      async (box: string) => {
        await git(box, 'checkout', '-q', '-b', 'idea');
        await git(box, 'commit', '-q', '--allow-empty', '-m', 'idea');
        await git(box, 'checkout', '-q', 'main');
      },
    ],
    [
      'a stash',
      async (box: string) => {
        await Bun.write(path.join(box, 'README.md'), 'later');
        await git(box, 'stash', '-q');
      },
    ],
  ])('keeps an old sandbox with %s', async (...[, change]) => {
    const desk = await createDesk();
    await commitAll(desk.repo);
    await work(desk, 'true');
    const [sandbox = ''] = await list(desk, 'sandboxes');
    await change(path.join(desk.home, 'sandboxes', sandbox, 'files'));
    makeOld(desk, 90);

    await using screen = await desk.open([]);
    await screen.waitFor('What should we make?');
    await screen.press(`/clean${ENTER}`);
    await screen.waitFor('go on with it');

    await expect(list(desk, 'sandboxes')).resolves.toStrictEqual([sandbox]);
  });

  it('deletes an old copy without work, and its session still opens', async () => {
    const desk = await createDesk();
    await commitAll(desk.repo);
    const id = await workInCopy(desk, 'cat README.md');
    makeOld(desk, 31);

    await openUntil(desk, 'jobs', 0);
    const { text } = await desk.run(
      ['resume', '--session', id, 'read it'],
      [{ args: { command: 'cat README.md' }, tool: 'bash' }, { repeat: 'results' }],
    );

    expect(text).toContain('# A project');
    await expect(desk.file('README.md').text()).resolves.toBe('# A project\n');
  });

  it.each([
    ['files', 'echo new > new.txt'],
    [
      'commits',
      'git -c user.name=a -c user.email=a@example.com commit -q --allow-empty -m "in the copy"',
    ],
  ])('keeps an old copy with %s until the developer deletes it', async (...[, command]) => {
    const desk = await createDesk();
    await commitAll(desk.repo);
    const id = await workInCopy(desk, command);
    makeOld(desk, 90);

    await using screen = await desk.open([]);
    await screen.waitFor('What should we make?');
    await screen.press(`/clean${ENTER}`);
    await screen.waitFor('delete its work');
    const before = await list(desk, 'jobs');
    await screen.press(DOWN);
    await screen.press(ENTER);
    await screen.waitFor('nowhere else?');
    await screen.press(DOWN);
    await screen.press(ENTER);
    await waitForCount(desk, 'jobs', 0);

    expect(before).toStrictEqual([id]);
    await expect(desk.file('README.md').text()).resolves.toBe('# A project\n');
  });
});

async function commitAll(repo: string): Promise<void> {
  await git(repo, 'init', '-q', '-b', 'main');
  await git(repo, 'add', '-A');
  await git(repo, 'commit', '-q', '-m', 'start');
}

async function work(desk: Desk, command: string): Promise<string> {
  const { events } = await desk.run(
    ['run', ...LOCAL, 'work'],
    [{ args: { command }, tool: 'bash' }, { text: 'Ok' }],
  );
  return events
    .flatMap((event) => (event.type === 'session_opened' ? [event.sessionId] : []))
    .join('');
}

/** Another session has the project, so this one gets a copy. */
async function workInCopy(desk: Desk, command: string): Promise<string> {
  await using first = await desk.open([{ text: 'Hello.' }], LOCAL);
  await first.waitFor('What should we make?');
  await first.press(`hi${ENTER}`);
  await first.waitFor('Hello.');
  const id = await work(desk, command);
  // Without a copy, a test would check nothing.
  await expect(list(desk, 'jobs')).resolves.toContain(id);
  return id;
}

function makeOld({ home }: Desk, days: number): void {
  using record = new Database(path.join(home, 'state/record.db'));
  record.run('UPDATE sessions SET used_at = ?', [Date.now() - days * DAY_MS]);
}

function makeOldest({ home }: Desk, days: number): void {
  using record = new Database(path.join(home, 'state/record.db'));
  record.run(
    'UPDATE sessions SET used_at = ? WHERE used_at = (SELECT min(used_at) FROM sessions)',
    [Date.now() - days * DAY_MS],
  );
}

async function list({ home }: Desk, name: string): Promise<readonly string[]> {
  const folder = path.join(home, name);
  return (await exists(folder)) ? readdir(folder) : [];
}

/** Opens the screen, and waits until so many places are left. */
async function openUntil(desk: Desk, name: string, count: number): Promise<void> {
  await using screen = await desk.open([]);
  await screen.waitFor('What should we make?');
  await waitForCount(desk, name, count);
}

async function waitForCount(desk: Desk, name: string, count: number): Promise<void> {
  const end = performance.now() + 20_000;
  let left = await list(desk, name);
  while (left.length !== count) {
    if (performance.now() > end) {
      throw new Error(`There are ${left.length} of ${name} after 20 seconds.`);
    }
    await Bun.sleep(50);
    left = await list(desk, name);
  }
}
