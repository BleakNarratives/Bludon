import { realpath } from 'node:fs/promises';

import { createCleaner, findSession, listSessions } from '@udon/session';
import { shareScreen, stopSession } from '@udon/session-host';
import type { LeftSession, ScreenOptions } from '@udon/tui';

import manifest from '../package.json' with { type: 'json' };
import { DESKTOP, hasIconFont } from './desktop.ts';
import {
  chooseModel,
  chooseSandbox,
  findHome,
  findSettings,
  FOR_AGENT,
  listSandboxes,
  readSettings,
  shorten,
} from './home.ts';
import { createModelBackend, findModelProblem } from './model-backend.ts';
import { createSessionBackend, createStarter } from './session-backend.ts';

export interface ShowOptions {
  readonly model: string | undefined;
  /** The id of an earlier session, or `latest`. The developer chooses from a list with `true`. */
  readonly resume?: string | true | undefined;
  /** Opens the list of the agents first. */
  readonly showsAgents?: boolean;
  readonly sandbox?: string | undefined;
}

/** Opens the screen in the current folder, until the developer leaves. */
export async function showScreen(options: ShowOptions): Promise<void> {
  const start = await createStarter(findHome(), await realpath(process.cwd()), options.sandbox);
  let left = await showProject(options, start);
  while (left.next !== undefined) {
    // The next one can belong to another project, and it keeps its own model and place.
    left = await showProject({ model: undefined, resume: left.next }, start);
  }
  const { goesOn, id } = left;
  if (id !== undefined) {
    const title = goesOn
      ? 'Udon works on in the background. Look at it with'
      : 'Go on with this session';
    process.stdout.write(`${title}:\n  udon --resume ${id}\n`);
  }
}

async function showProject(
  options: ShowOptions,
  start: Awaited<ReturnType<typeof createStarter>>,
): Promise<LeftSession> {
  const { model, sandbox } = options;
  const home = findHome();
  const { earlier, repo } = await findEarlier(home, options);
  const settings = await readSettings(home);
  // Only the screen needs its native library, so the other commands do not load it.
  const { openScreen } = await import('@udon/tui');
  const leaving = new AbortController();
  const cleaner = createCleaner({
    home,
    sandboxes: listSandboxes(home),
    signal: leaving.signal,
  });
  const chosen = await chooseModel(home, model);
  const left = await openScreen({
    backend: {
      ...DESKTOP,
      ...createModelBackend(home, repo),
      ...createSessionBackend(home, repo, { sandbox, signal: leaving.signal }),
      ...start,
      cleanUp: async () => cleaner.clean(repo),
      deleteSession: async (id) => {
        await stopSession(home, id);
        await cleaner.deleteSession(id);
      },
      deleteWork: cleaner.deleteWork,
      folder: shorten(repo),
      hasIcons: await hasIconFont(),
      isForAgent: isForAgent(),
      readBranch: async () => readBranch(repo),
      sandbox: await chooseSandbox(sandbox, repo),
      saveSettings: async (next) => {
        await findSettings(home).write(`${JSON.stringify(next)}\n`);
      },
      settings,
      share: async (screen) => shareScreen(home, { ...screen, info: { folder: shorten(repo) } }),
      version: manifest.version,
    },
    earlier,
    model: chosen,
    // An earlier session has a model of its own.
    problem: earlier === undefined ? await findModelProblem(home, chosen) : undefined,
  });
  leaving.abort();
  return left;
}

/** Only an Udon with a home of its own, because an agent then answers in place of the developer. */
function isForAgent(): boolean {
  return Bun.env[FOR_AGENT] === '1' && Bun.env['UDON_HOME'] !== undefined;
}

/** Finds a mistake before the screen opens, because the terminal then still shows it. */
async function findEarlier(
  home: string,
  { model, resume, showsAgents = false }: ShowOptions,
): Promise<{ readonly earlier: ScreenOptions['earlier']; readonly repo: string }> {
  const repo = await realpath(process.cwd());
  if (resume === undefined) {
    return { earlier: showsAgents ? 'agents' : undefined, repo };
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
