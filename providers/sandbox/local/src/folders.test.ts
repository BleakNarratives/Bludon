import { afterAll, expect, test } from 'bun:test';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { testSandboxProvider } from '@udon/provider-tests';

import { createFolderSandboxes } from './index.ts';

const home = path.join(tmpdir(), `udon-sandboxes-${Bun.randomUUIDv7()}`);
const provider = createFolderSandboxes(home);

afterAll(async () => {
  await rm(home, { force: true, recursive: true });
});

testSandboxProvider(provider);

test('stops what a command left in the background when the sandbox is destroyed', async () => {
  const sandbox = await provider.create();
  const beat = path.join(home, 'beat');
  await sandbox.run({
    command: `(while true; do date +%s%N > "${beat}"; sleep 0.1; done) & sleep 0.3`,
    cwd: sandbox.folder,
    env: {},
    onOutput: () => {
      // The command writes nothing here.
    },
    onReady: () => {
      // The sandbox keeps the handle itself.
    },
  });

  await sandbox.destroy();

  const last = Bun.file(beat).lastModified;
  await Bun.sleep(500);
  expect(Bun.file(beat).lastModified).toBe(last);
});

test('finds only its own sandboxes, never another folder', async () => {
  await expect(provider.reopen('../..')).resolves.toBeUndefined();
  await expect(provider.reopen('')).resolves.toBeUndefined();
});
