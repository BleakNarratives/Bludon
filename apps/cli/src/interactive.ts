import { realpath } from 'node:fs/promises';
import path from 'node:path';

import { createCleaner } from '@udon/session';
import { z } from 'zod';

import manifest from '../package.json' with { type: 'json' };
import { DESKTOP, hasIconFont } from './desktop.ts';
import { chooseSandbox, DEFAULT_MODEL, findHome, listSandboxes } from './home.ts';
import { createModelBackend } from './model-backend.ts';
import { createSessionBackend } from './session-backend.ts';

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
      hasIcons: await hasIconFont(),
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
