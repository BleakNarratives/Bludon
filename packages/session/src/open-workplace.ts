import { exists, rm } from 'node:fs/promises';

import type { SandboxProvider } from '@udon/provider-api';
import { findProject, refuseHome } from '@udon/workspace';
import type { JobPlace, JobRecord, SessionRow } from '@udon/workspace';

import { findState, NO_SANDBOX } from './job-places.ts';
import { noteRecipe, tellLostRecipe } from './known-recipe.ts';
import { checkOldPlace, describeMove, dropOldPlace, orRest } from './move.ts';
import type { OpenSessionOptions } from './options.ts';
import { openOwnFolder } from './own-folder.ts';
import { RecipeGate } from './recipe-gate.ts';
import { openSandboxPlace } from './workplace.ts';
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
 * another one in a sandbox gets a copy. An earlier session stays where it was, or it moves.
 */
export async function openWorkplace(
  options: OpenSessionOptions,
  needs: WorkplaceNeeds,
): Promise<Workplace> {
  const { home, moveTo, sandbox = NO_SANDBOX } = options;
  const { record, resources, row } = needs;
  const project = await findProject(row.repo);
  const { provider, saved } = await findEarlierPlace(home, needs, project);
  const isEarlier = record.findSession(row.id) !== null;
  const now = isEarlier ? provider : sandbox;
  const wanted = saved?.folder ?? project;
  const lock = record.lockFolder(wanted);
  resources.use(lock);
  const place = { isLocked: lock !== undefined, project, saved, wanted };
  if (!isEarlier || moveTo === undefined || moveTo.place === now) {
    return openPlace(options, needs, { ...place, name: now });
  }
  const old = await checkOldPlace(options, { job: saved, sessionId: row.id }, moveTo);
  // The record of the files stays, so the new sandbox gets all of them.
  const nextJob = saved === null ? null : { ...saved, provider: moveTo.place, sandbox: '' };
  const next = await orRest(old, async () =>
    openPlace(options, needs, { ...place, name: moveTo.place, saved: nextJob }),
  );
  if (next.sandbox === null) {
    record.saveJob(row.id, { folder: wanted, provider: moveTo.place, sandbox: '' });
  } else {
    next.keep();
  }
  await dropOldPlace(old, needs.onEvent);
  return { ...next, notice: describeMove(now, next) };
}

interface Wanted {
  readonly name: string;
  readonly project: string;
  readonly saved: JobPlace | null;
  /** The folder of the session, when nobody else has it. */
  readonly wanted: string;
  readonly isLocked: boolean;
}

async function openPlace(
  { home, onRecipe, runner, sandboxes }: OpenSessionOptions,
  { onEvent, record, row }: WorkplaceNeeds,
  { isLocked, name, project, saved, wanted }: Wanted,
): Promise<Workplace> {
  if (name === NO_SANDBOX) {
    const state = findState(home, row.id);
    return wanted === project
      ? openOwnFolder({ folder: row.repo, runner })
      : openOwnFolder({ copyOf: { project, state }, folder: wanted, runner });
  }
  if (saved !== null && !isLocked) {
    throw new Error(`Another session works in ${wanted}. Close it first.`);
  }
  await refuseHome(project, home);
  await noteRecipe(record, project);
  const gate = new RecipeGate({
    dialog: onRecipe,
    onNews: (news) => {
      onEvent({ ...news, type: 'environment' });
    },
    project,
    record,
  });
  await gate.hideEarlier();
  const place = await openSandboxPlace({
    folder: isLocked ? wanted : undefined,
    gate,
    home,
    isTrusted: record.isTrusted(project),
    onEvent,
    project,
    provider: await findProvider(sandboxes, name),
    record,
    saved,
    sessionId: row.id,
  });
  if (place.prepare !== undefined) {
    await tellLostRecipe(record, project, onEvent);
  }
  return place;
}

async function findEarlierPlace(
  home: string,
  { record, row }: WorkplaceNeeds,
  project: string,
): Promise<{ readonly provider: string; readonly saved: JobPlace | null }> {
  const saved = record.findJob(row.id);
  const provider = saved?.provider ?? NO_SANDBOX;
  if (saved === null || saved.folder === project || (await exists(saved.folder))) {
    return { provider, saved };
  }
  // Udon deleted the old copy. Its record would take all files for deleted ones.
  await rm(findState(home, row.id), { force: true, recursive: true });
  return { provider, saved: null };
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
