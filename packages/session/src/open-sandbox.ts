import { rm } from 'node:fs/promises';
import path from 'node:path';

import type { Sandbox } from '@udon/provider-api';
import { copyProject } from '@udon/workspace';
import type { JobPlace } from '@udon/workspace';

import { forgetCommits } from './forget-commits.ts';
import { findCopies } from './job-places.ts';
import { nameState } from './saved-state.ts';
import type { SandboxPlaceOptions } from './workplace.ts';

/** A sandbox can be gone after a while. The record has all files, so a new one gets them. */
export async function findSandbox(
  {
    folder,
    isTrusted,
    onStep,
    project,
    provider,
  }: SandboxPlaceOptions & { readonly folder: string },
  saved: JobPlace | null,
  undo: AsyncDisposableStack,
): Promise<Sandbox> {
  onStep?.('starts');
  const earlier = saved === null ? undefined : await provider.reopen(saved.sandbox);
  if (earlier !== undefined) {
    return earlier;
  }
  const from = isTrusted ? await nameState(project, folder) : undefined;
  const sandbox = await provider.create({ from });
  undo.defer(async () => sandbox.destroy());
  if (from !== undefined) {
    await forgetCommits(sandbox);
  }
  return sandbox;
}

export async function createCopy(
  { home, project, sessionId }: SandboxPlaceOptions,
  undo: AsyncDisposableStack,
): Promise<string> {
  const folder = path.join(findCopies(home), sessionId, path.basename(project));
  undo.defer(async () => rm(path.dirname(folder), { force: true, recursive: true }));
  await copyProject(project, folder);
  return folder;
}
