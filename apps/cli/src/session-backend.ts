import { findUsualPlace, listSessions, readHistory, saveUsualPlace } from '@udon/session';
import { connectSession, readStatus } from '@udon/session-host';
import type { Backend, EarlierSession } from '@udon/tui';

import { chooseSandbox } from './home.ts';
import { nameHostCommand } from './host.ts';
import { createPlaceBackend } from './place-backend.ts';

/** The sessions of one project, for the screen. */
export function createSessionBackend(
  home: string,
  repo: string,
  sandbox: string | undefined,
): Pick<
  Backend,
  | 'connectPlace'
  | 'listPlaces'
  | 'listSessions'
  | 'open'
  | 'readHistory'
  | 'readUsualPlace'
  | 'saveUsualPlace'
> {
  return {
    ...createPlaceBackend(home),
    listSessions: async () => {
      const sessions = await listSessions(home, repo);
      return Promise.all(
        sessions.map(async ({ id, isOpen, model, sandbox: place, text, title, usedAt }) => ({
          id,
          model,
          sandbox: place,
          state: isOpen ? await readState(home, id) : 'closed',
          text,
          title,
          usedAt,
        })),
      );
    },
    open: async ({ model, moveTo, onRecipe, onRemote, onStep, session }, onEvent) => {
      const id = session ?? Bun.randomUUIDv7();
      return connectSession({
        command: nameHostCommand(id),
        folder: repo,
        home,
        onEvent,
        onRecipe,
        onRemote,
        onStep,
        sessionId: id,
        wanted: {
          model,
          moveTo,
          resume: session,
          // The project can get a recipe while the screen is open.
          sandbox: await chooseSandbox(moveTo?.place ?? sandbox, repo),
        },
      });
    },
    readHistory: async (id) => readHistory(home, id),
    readUsualPlace: async () => {
      const { isChosen, place } = await findUsualPlace(home, repo);
      return isChosen ? place : null;
    },
    saveUsualPlace: async (place) => saveUsualPlace(home, repo, place),
  };
}

/** Another process has the session. It can work there without a screen. */
async function readState(home: string, id: string): Promise<EarlierSession['state']> {
  const status = await readStatus(home, id);
  return status === undefined || status.hasScreen ? 'elsewhere' : 'works';
}
