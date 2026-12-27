import { connectServer } from '@udon/session-host';
import type { LeftSession } from '@udon/tui';
import { z } from 'zod';

import manifest from '../package.json' with { type: 'json' };
import { DESKTOP, hasIconFont } from './desktop.ts';
import { findHome, findSettings, readNotifies, readSettings } from './home.ts';
import { createGuestBackend, createRemoteBackend } from './remote-backend.ts';
import type { OwnParts, Server } from './remote-backend.ts';
import type { ServerDesk } from './server-desk.ts';

const ownChoice = z.object({ mode: z.unknown(), model: z.unknown() });

/** Opens the screen of a session on another computer. */
export async function join(
  place: string,
  { resume }: { readonly resume?: string | true | undefined },
): Promise<void> {
  const server = await connectServer<ServerDesk>(place);
  const { guest, version } = server.entered;
  try {
    if (version !== manifest.version) {
      process.stderr.write(
        `The server has Udon ${version}, and this computer has ${manifest.version}. Update the older one when something does not work.\n`,
      );
    }
    await (guest === undefined
      ? showDesk(server, place, resume)
      : showShared(server, { ...guest, wanted: resume }));
  } finally {
    server.close();
  }
}

async function showDesk(
  server: Server,
  place: string,
  resume: string | true | undefined,
): Promise<void> {
  let left = await showFolder(server, server.folder, resume);
  while (left?.next !== undefined) {
    left = await showFolder(server, server.folder, left.next);
  }
  if (left?.id !== undefined) {
    const title = left.goesOn ? 'Udon works on there. Look at it with' : 'Go on with this session';
    process.stdout.write(`${title}:\n  udon join ${place} --resume ${left.id}\n`);
  }
}

async function showFolder(
  server: Server,
  named: string,
  resume: string | true | undefined,
): Promise<LeftSession | undefined> {
  const found =
    typeof resume === 'string'
      ? await server.ask(async (gate) => gate.desk(named).findSession(resume))
      : { folder: named, id: undefined };
  const state = await server.ask(async (gate) => gate.desk(found.folder).describe());
  if (resume === true && !state.hasSessions) {
    throw new Error(`There is no session for ${state.shown} on the server.`);
  }
  const { openScreen } = await import('@udon/tui');
  return openScreen(
    async () => ({
      backend: createRemoteBackend(server, state, await createOwnParts()),
      earlier:
        found.id === undefined ? resume === true || undefined : { id: found.id, model: undefined },
      model: state.model,
      problem: state.problem,
    }),
    // The command of the terminal would open the session on this computer.
    { resumeToken: '' },
  );
}

/** The person has only the sessions of their invitation. */
async function showShared(
  server: Server,
  {
    mayWrite,
    name,
    wanted,
  }: {
    readonly mayWrite: boolean;
    readonly name: string;
    readonly wanted: string | true | undefined;
  },
): Promise<void> {
  const sessions = await server.listShared();
  const [first] = sessions;
  const id = typeof wanted === 'string' ? wanted : first?.id;
  if (id === undefined || (typeof wanted !== 'string' && sessions.length > 1)) {
    const lines = sessions.map(
      (one) => `  ${one.id}  ${one.title}${one.isOpen ? '  (open now)' : ''}`,
    );
    process.stdout.write(
      `You are invited to these sessions. Choose one with --resume <id>:\n${lines.join('\n')}\n`,
    );
    return;
  }
  const { openScreen } = await import('@udon/tui');
  await openScreen(
    async () => ({
      backend: createGuestBackend(server, await createOwnParts(), { mayWrite, name }),
      earlier: { id, model: undefined },
      model: '',
    }),
    { resumeToken: '' },
  );
}

async function createOwnParts(): Promise<OwnParts> {
  const home = findHome();
  const settings = await readSettings(home);
  return {
    ...DESKTOP,
    hasIcons: await hasIconFont(),
    isForAgent: false,
    notifies: await readNotifies(home),
    saveSettings: async (next) => {
      // The model and the mode belong to the sessions of this computer.
      const kept = ownChoice.safeParse(settings).data;
      await findSettings(home).write(
        `${JSON.stringify({ ...next, mode: kept?.mode, model: kept?.model })}\n`,
      );
    },
    settings,
    share: async () => {
      await Promise.resolve();
      throw new Error('Share the screen on the server.');
    },
    version: manifest.version,
  };
}
