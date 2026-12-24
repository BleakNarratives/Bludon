import { realpath } from 'node:fs/promises';
import path from 'node:path';

import { createCleaner, findSession, listSessions } from '@udon/session';
import type { ScreenOptions } from '@udon/tui';
import { z } from 'zod';

import manifest from '../package.json' with { type: 'json' };
import { DESKTOP, hasIconFont } from './desktop.ts';
import { chooseSandbox, DEFAULT_MODEL, findHome, listSandboxes } from './home.ts';
import { createModelBackend } from './model-backend.ts';
import { createSessionBackend } from './session-backend.ts';

const savedModel = z.object({ model: z.string() });

export interface ShowOptions {
  readonly model: string | undefined;
  /** The id of an earlier session, or `latest`. The developer chooses from a list with `true`. */
  readonly resume?: string | true | undefined;
  readonly sandbox?: string | undefined;
}

/** Opens the screen in the current folder, until the developer leaves. */
export async function showScreen({ model, resume, sandbox }: ShowOptions): Promise<void> {
  const home = findHome();
  const { earlier, repo } = await findEarlier(home, { model, resume });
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
  const { goesOn, id } = await openScreen({
    backend: {
      ...DESKTOP,
      ...createModelBackend(home),
      ...createSessionBackend(home, repo, sandbox),
      cleanUp: async () => cleaner.clean(repo),
      deleteWork: cleaner.deleteWork,
      folder: shorten(repo),
      hasIcons: await hasIconFont(),
      readBranch: async () => readBranch(repo),
      sandbox: await chooseSandbox(sandbox, repo),
      saveSettings: async (next) => {
        await settingsFile.write(`${JSON.stringify(next)}\n`);
      },
      settings,
      version: manifest.version,
    },
    earlier,
    model: model ?? Bun.env['UDON_MODEL'] ?? chosen ?? DEFAULT_MODEL,
  });
  leaving.abort();
  if (id !== undefined) {
    const title = goesOn
      ? 'Udon works on in the background. Look at it with'
      : 'Go on with this session';
    process.stdout.write(`${title}:\n  udon --resume ${id}\n`);
  }
}

/** Finds a mistake before the screen opens, because the terminal then still shows it. */
async function findEarlier(
  home: string,
  { model, resume }: ShowOptions,
): Promise<{ readonly earlier: ScreenOptions['earlier']; readonly repo: string }> {
  const repo = await realpath(process.cwd());
  if (resume === undefined) {
    return { earlier: undefined, repo };
  }
  if (resume !== true) {
    // A session works in its own folder, wherever the developer is now.
    const found = await findSession(home, repo, resume);
    return { earlier: { id: found.id, model }, repo: found.repo };
  }
  const { length } = await listSessions(home, repo);
  if (length === 0) {
    throw new Error(`There is no session for ${repo}.`);
  }
  return { earlier: true, repo };
}

/** A file that is missing or broken is no reason to stay closed. */
async function readSettings(file: Bun.BunFile): Promise<unknown> {
  try {
    return await file.json();
  } catch {
    return {};
  }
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
