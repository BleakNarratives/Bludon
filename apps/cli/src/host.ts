import { readConfig } from '@udon/config';
import { localRunner } from '@udon/sandbox-local';
import { openSession } from '@udon/session';
import { hostSession } from '@udon/session-host';

import { findHome, listSandboxes, PLUGINS } from './home.ts';

/** Runs the engine of one session in this process, which belongs to no terminal. */
export async function host(id: string): Promise<void> {
  const home = findHome();
  const {
    background,
    'check-after-turn': hasChecks,
    'side-notes': hasSideNotes,
  } = await readConfig(home);
  await hostSession({
    home,
    limits: { atOnce: background['at-once'], minutes: background.minutes },
    open: async (wanted, hooks) =>
      openSession({
        ...wanted,
        ...hooks,
        hasChecks,
        hasSideNotes,
        home,
        newId: id,
        providers: PLUGINS,
        repo: process.cwd(),
        runner: localRunner,
        sandboxes: listSandboxes(home),
      }),
    sessionId: id,
  });
}

/** The command that starts such a process. */
export function nameHostCommand(id: string): readonly string[] {
  const script = Bun.isStandaloneExecutable ? [] : [Bun.main];
  return [process.execPath, ...script, 'host', id];
}
