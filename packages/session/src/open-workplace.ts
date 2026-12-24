import { exists, rm } from 'node:fs/promises';

import type { SandboxProvider } from '@udon/provider-api';
import { findProject, refuseHome } from '@udon/workspace';
import type { JobRecord, SessionRow } from '@udon/workspace';

import { findState } from './job-places.ts';
import type { OpenSessionOptions } from './options.ts';
import { RecipeGate } from './recipe-gate.ts';
import { openOwnFolder, openSandboxPlace } from './workplace.ts';
import type { Workplace } from './workplace.ts';

export interface WorkplaceNeeds {
  readonly onEvent: OpenSessionOptions['onEvent'];
  readonly record: JobRecord;
  readonly row: SessionRow;
  /** Keeps the lock of the folder until the session ends. */
  readonly resources: AsyncDisposableStack;
}

/**
 * Two agents must not work in one folder. The first session gets the folder of the developer, and
 * another one in a sandbox gets a copy. An earlier session stays where it was.
 */
export async function openWorkplace(
  { home, onRecipe, runner, sandbox, sandboxes }: OpenSessionOptions,
  { onEvent, record, resources, row }: WorkplaceNeeds,
): Promise<Workplace> {
  const known = record.findJob(row.id);
  const isEarlier = record.findSession(row.id) !== null;
  const name = isEarlier ? known?.provider : sandbox;
  const project = await findProject(row.repo);
  const isGone = known !== null && known.folder !== project && !(await exists(known.folder));
  if (isGone) {
    // Udon deleted the old copy. Its record would take all files for deleted ones.
    await rm(findState(home, row.id), { force: true, recursive: true });
  }
  const saved = isGone ? null : known;
  const wanted = saved?.folder ?? project;
  const lock = record.lockFolder(wanted);
  resources.use(lock);
  if (name === undefined) {
    return openOwnFolder(row.repo, runner);
  }
  if (saved !== null && lock === undefined) {
    throw new Error(`Another session works in ${wanted}. Close it first.`);
  }
  await refuseHome(project, home);
  return openSandboxPlace({
    folder: lock === undefined ? undefined : wanted,
    gate: new RecipeGate({
      dialog: onRecipe,
      onNews: (news) => {
        onEvent({ ...news, type: 'environment' });
      },
      project,
      record,
    }),
    home,
    isTrusted: record.isTrusted(project),
    onEvent,
    project,
    provider: await findProvider(sandboxes, name),
    record,
    sessionId: row.id,
  });
}

export async function findProvider(
  sandboxes: readonly SandboxProvider[],
  name: string,
): Promise<SandboxProvider> {
  const provider = sandboxes.find((one) => one.name === name);
  if (provider === undefined) {
    const known = sandboxes.map((one) => one.name).join(', ');
    throw new Error(`Udon does not know the sandbox "${name}". It knows: ${known}.`);
  }
  return provider.choose?.() ?? provider;
}
