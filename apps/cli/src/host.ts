import { readConfig } from '@udon/config';
import { localRunner } from '@udon/sandbox-local';
import { openSession } from '@udon/session';
import { hostSession } from '@udon/session-host';

import { findAbilities } from './abilities.ts';
import { findHome, listSandboxes, nameUdon, PLUGINS } from './home.ts';
import { notify } from './notify.ts';

/** Runs the engine of one session in this process, which belongs to no terminal. */
export async function host(id: string): Promise<void> {
  const home = findHome();
  const config = await readConfig(home);
  const { background, 'check-after-turn': hasChecks, 'side-notes': hasSideNotes } = config;
  const abilities = findAbilities(home, config);
  await hostSession({
    home,
    limits: { atOnce: background['at-once'], minutes: background.minutes },
    onNotice: (state, title) => {
      void notify(home, id, { state, title });
    },
    open: async (wanted, hooks) =>
      openSession({
        ...wanted,
        ...hooks,
        abilities,
        hasChecks,
        hasSideNotes,
        home,
        memory: config.memory,
        newId: id,
        providers: PLUGINS,
        repo: process.cwd(),
        runner: localRunner,
        sandboxes: listSandboxes(home),
        spending: config.spending,
        startFleet: config['start-fleet'],
      }),
    sessionId: id,
  });
}

/** The command that starts such a process. */
export function nameHostCommand(id: string): readonly string[] {
  return [...nameUdon(), 'host', id];
}

/** Gives an agent the screen of Udon. The other commands need no such server, so they do not load it. */
export async function serveScreens(): Promise<void> {
  const { serveAgent } = await import('./agent-server.ts');
  await serveAgent();
}
