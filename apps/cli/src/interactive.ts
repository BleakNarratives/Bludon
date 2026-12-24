import { realpath } from 'node:fs/promises';
import path from 'node:path';

import { localRunner } from '@udon/sandbox-local';
import {
  createCleaner,
  findUsualPlace,
  listSessions,
  NO_SANDBOX,
  openSession,
  saveUsualPlace,
} from '@udon/session';
import type { Backend } from '@udon/tui';
import { z } from 'zod';

import manifest from '../package.json' with { type: 'json' };
import { DESKTOP } from './desktop.ts';
import { chooseSandbox, DEFAULT_MODEL, findHome, listSandboxes, PLUGINS } from './home.ts';
import { createModelBackend } from './model-backend.ts';

/** Where a session can go on. A plain folder of its own is only for tests and trials. */
const PLACES = [
  { hasWall: false, id: NO_SANDBOX, name: 'Your folder' },
  { hasWall: true, id: 'local:docker', name: 'Docker' },
  { hasWall: true, id: 'local:podman', name: 'Podman' },
  { hasWall: true, id: 'local:apple', name: 'Apple container' },
] as const;

const savedModel = z.object({ model: z.string() });

/** Opens the screen in the current folder, until the developer leaves. */
export async function showScreen(
  model: string | undefined,
  sandbox: string | undefined,
): Promise<void> {
  const home = findHome();
  const repo = await realpath(process.cwd());
  const settingsFile = Bun.file(path.join(home, 'state', 'screen.json'));
  const settings = await readSettings(settingsFile);
  const chosen = savedModel.safeParse(settings).data?.model;
  // Only the screen needs its native library, so the other commands do not load it.
  const { openScreen } = await import('@udon/tui');
  const leaving = new AbortController();
  const cleaner = createCleaner({
    home,
    sandboxes: listSandboxes(home),
    signal: leaving.signal,
  });
  await openScreen({
    backend: {
      ...DESKTOP,
      ...createModelBackend(home),
      ...createSessionBackend(home, repo, sandbox),
      cleanUp: async () => cleaner.clean(repo),
      deleteWork: cleaner.deleteWork,
      folder: shorten(repo),
      readBranch: async () => readBranch(repo),
      sandbox: await chooseSandbox(sandbox, repo),
      saveSettings: async (next) => {
        await settingsFile.write(`${JSON.stringify(next)}\n`);
      },
      settings,
      version: manifest.version,
    },
    model: model ?? Bun.env['UDON_MODEL'] ?? chosen ?? DEFAULT_MODEL,
  });
  leaving.abort();
}

/** A file that is missing or broken is no reason to stay closed. */
async function readSettings(file: Bun.BunFile): Promise<unknown> {
  try {
    return await file.json();
  } catch {
    return {};
  }
}

function createSessionBackend(
  home: string,
  repo: string,
  sandbox: string | undefined,
): Pick<Backend, 'listSessions' | 'open' | 'places' | 'readUsualPlace' | 'saveUsualPlace'> {
  return {
    listSessions: async () => listSessions(home, repo),
    open: async ({ model, moveTo, onRecipe, session }, onEvent) => {
      const opened = await openSession({
        home,
        model,
        moveTo,
        onEvent,
        onRecipe,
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
    places: PLACES,
    readUsualPlace: async () => {
      const { isChosen, place } = await findUsualPlace(home, repo);
      return isChosen ? place : null;
    },
    saveUsualPlace: async (place) => saveUsualPlace(home, repo, place),
  };
}

/** The branch of the repository. Nothing when the folder is no repository. */
async function readBranch(repo: string): Promise<string | undefined> {
  try {
    const git = Bun.spawn(['git', 'branch', '--show-current'], {
      cwd: repo,
      stderr: 'ignore',
      stdin: 'ignore',
      windowsHide: true,
    });
    const output = await git.stdout.text();
    const name = output.trim();
    return name === '' ? undefined : name;
  } catch {
    return undefined;
  }
}

function shorten(folder: string): string {
  const own = Bun.env['HOME'];
  return own !== undefined && folder.startsWith(`${own}${path.sep}`)
    ? `~${folder.slice(own.length)}`
    : folder;
}
