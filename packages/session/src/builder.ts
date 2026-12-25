import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { Sandbox, SandboxProvider, StateName } from '@udon/provider-api';
import { copyProject, openSharedFiles } from '@udon/workspace';
import type { SharedFiles } from '@udon/workspace';

import { prepareSandbox } from './environment.ts';
import { forgetCommits } from './forget-commits.ts';
import { nameState } from './saved-state.ts';

/**
 * Installs everything in a sandbox of its own and saves the result, so that the next sandbox starts
 * faster. The sandbox of a session is never saved, because the agent can change every program in it.
 */
export async function buildState(
  project: string,
  provider: SandboxProvider,
  /** Ends the work. Nothing is saved then. */
  signal: AbortSignal,
): Promise<void> {
  await using resources = new AsyncDisposableStack();
  const { files, folder, sandbox } = await openBuilder(project, { provider }, resources);
  const environment = resources.use(
    prepareSandbox(
      files,
      { own: folder, there: sandbox.folder },
      {
        isForSaving: true,
        onNews: () => {
          // The session said the same about its own sandbox.
        },
      },
    ),
  );
  const { problem } = await environment.prepare(signal);
  if (problem === undefined && !signal.aborted) {
    await environment.stop();
    await saveState(sandbox, { folder, project }, signal);
  }
}

/** Keeps what the recipe in `folder` installed. */
export async function saveState(
  sandbox: Sandbox,
  { folder, project }: { readonly folder: string; readonly project: string },
  signal?: AbortSignal,
): Promise<void> {
  const name = await nameState(project, folder);
  if (name !== undefined) {
    await sandbox.save?.(name, signal);
  }
}

export interface Copy {
  readonly files: SharedFiles;
  /** The copy on this computer. */
  readonly folder: string;
  readonly sandbox: Sandbox;
}

export interface Start {
  readonly provider: SandboxProvider;
  /** A saved state, which it starts with when it is there. */
  readonly from?: StateName | undefined;
}

/** Opens a sandbox that nobody used, with a copy of the project. All of it goes with `resources`. */
export async function openBuilder(
  project: string,
  { from, provider }: Start,
  resources: AsyncDisposableStack,
): Promise<Copy> {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'udon-environment-')));
  resources.defer(async () => rm(root, { force: true, recursive: true }));
  const folder = path.join(root, 'copy', path.basename(project));
  await copyProject(project, folder);
  const sandbox = await provider.create({ from, isTemporary: true });
  resources.defer(sandbox.destroy);
  if (from !== undefined) {
    await forgetCommits(sandbox);
  }
  if (sandbox.isOnSharedMachine) {
    throw new Error(
      'This sandbox has no wall, so the recipe would install things on your computer. Use a container.',
    );
  }
  const files = resources.use(await openFiles(root, folder, sandbox));
  return { files, folder, sandbox };
}

async function openFiles(root: string, folder: string, sandbox: Sandbox): Promise<SharedFiles> {
  return openSharedFiles({
    folder,
    onError: () => {
      // The sync before the next command tries again, and says what is wrong.
    },
    sandbox,
    state: path.join(root, 'state'),
  });
}
