import { describe, expect, it, setDefaultTimeout } from 'bun:test';

import { testSandboxProvider } from '@udon/provider-tests';

import { createContainerSandboxes } from './containers.ts';
import type { Engine } from './engines.ts';

/**
 * An engine is a program of the developer, so these tests run only where it is installed.
 * `variable` turns them on for an engine that is often installed but off.
 */
export function testEngine(engine: Engine, variable?: string): void {
  const isWanted = variable === undefined || Bun.env[variable] === '1';
  setDefaultTimeout(60_000);
  describe.skipIf(!isWanted || Bun.which(engine.program) === null)(engine.title, () => {
    const provider = createContainerSandboxes(engine);

    testSandboxProvider(provider);

    it('keeps the files while it is suspended, and ends its commands', async () => {
      const sandbox = await provider.create();
      const handles: string[] = [];
      await sandbox.run({
        command: 'echo kept > note; sleep 60 >/dev/null 2>&1 &',
        cwd: sandbox.folder,
        env: {},
        onOutput: () => {
          // The command writes nothing here.
        },
        onReady: (handle) => {
          handles.push(handle);
        },
      });

      await sandbox.suspend();
      const found = await provider.reopen(sandbox.id);
      const note = await found?.readFile('note');
      const running = await found?.findRunning(handles);
      await sandbox.destroy();

      expect(note).toStrictEqual(new TextEncoder().encode('kept\n'));
      expect(running).toBeEmpty();
    });
  });
}
