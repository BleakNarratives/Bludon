import { localRunner } from '@udon/sandbox-local';
import {
  findUsualPlace,
  listSessions,
  openSession,
  readHistory,
  saveUsualPlace,
} from '@udon/session';
import type { Backend } from '@udon/tui';

import { chooseSandbox, listSandboxes, PLUGINS } from './home.ts';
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
    listSessions: async () => listSessions(home, repo),
    open: async ({ model, moveTo, onRecipe, onRemote, onStep, session }, onEvent) => {
      const opened = await openSession({
        home,
        model,
        moveTo,
        onEvent,
        onRecipe,
        onRemote,
        onStep,
        providers: PLUGINS,
        repo,
        resume: session,
        runner: localRunner,
        // The project can get a recipe while the screen is open.
        sandbox: await chooseSandbox(moveTo?.place ?? sandbox, repo),
        sandboxes: listSandboxes(home),
      });
      return {
        ...opened,
        close: async () => {
          await opened[Symbol.asyncDispose]();
        },
      };
    },
    readHistory: async (id) => readHistory(home, id),
    readUsualPlace: async () => {
      const { isChosen, place } = await findUsualPlace(home, repo);
      return isChosen ? place : null;
    },
    saveUsualPlace: async (place) => saveUsualPlace(home, repo, place),
  };
}
