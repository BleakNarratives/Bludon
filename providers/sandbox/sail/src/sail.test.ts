import { describe, expect, it, setDefaultTimeout } from 'bun:test';

import type { SandboxProvider } from '@udon/provider-api';
import { testSandboxProvider } from '@udon/provider-tests';

import { createAccount } from './account.ts';
import { createSailSandboxes } from './sail.ts';

setDefaultTimeout(120_000);

/** These tests start real machines, so they cost money. They run only with a key in this folder. */
function findKeyHome(): string {
  return Bun.env['UDON_TEST_SAIL'] ?? '';
}

describe.skipIf(findKeyHome() === '')('Sail', () => {
  const sail = createSailSandboxes(findKeyHome());
  // A test that breaks must not leave a machine that runs for ever.
  const provider: SandboxProvider = {
    ...sail,
    create: async (wanted) => sail.create({ ...wanted, isTemporary: true }),
  };

  testSandboxProvider(provider);

  it('wakes a sandbox with its files', async () => {
    const sandbox = await provider.create();
    await sandbox.writeFile('note', Buffer.from('kept'));

    await sandbox.suspend();
    const found = await provider.reopen(sandbox.id);
    const note = await found?.readFile('note');
    await sandbox.destroy();

    expect(note).toStrictEqual(new TextEncoder().encode('kept'));
  });

  it('starts with a saved state of the same name only', async () => {
    const state = { key: 'tools', project: `/made-up/${Bun.randomUUIDv7()}` };
    const builder = await provider.create();
    await builder.writeFile('/opt/tool', Buffer.from('installed'));
    await builder.save?.(state);
    const [same, other] = await Promise.all([
      provider.create({ from: state }),
      provider.create({ from: { ...state, key: 'others' } }),
    ]);

    const tools = await Promise.all([same.readFile('/opt/tool'), other.readFile('/opt/tool')]);
    await Promise.all([builder, same, other].map(async (one) => one.destroy()));
    await deleteSaved(builder.id);

    expect(tools).toStrictEqual([new TextEncoder().encode('installed'), undefined]);
  });

  it('opens a server on this computer', async () => {
    const sandbox = await provider.create();
    await sandbox.writeFile('page', Buffer.from('hello'));
    await sandbox.run({
      command: 'python3 -m http.server 8123 >/dev/null 2>&1 & sleep 2',
      cwd: sandbox.folder,
      env: {},
      onOutput: () => {
        // It says nothing.
      },
      onReady: () => {
        // Nobody looks for it again.
      },
    });

    const opened = await sandbox.forward?.(8123);
    const answer = await fetch(`http://localhost:${opened?.port}/page`);
    const text = await answer.text();
    await opened?.[Symbol.asyncDispose]();
    await sandbox.destroy();

    expect(text).toBe('hello');
  });
});

describe('Sail without a key', () => {
  it('says how to give one', async () => {
    await expect(createSailSandboxes('/no/such/folder').create()).rejects.toThrow(
      'udon login sail',
    );
  });
});

/** A saved state stays for a month, and a test must leave nothing behind. */
async function deleteSaved(sandboxId: string): Promise<void> {
  const { checkpoints, client } = await createAccount(findKeyHome())();
  const saved = await checkpoints.list({ client, sailbox: sandboxId });
  await Promise.all(saved.map(async (one) => one.delete()));
}
