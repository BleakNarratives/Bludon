import { hostname } from 'node:os';

import type { Sailbox, SailboxCheckpoint } from '@sailresearch/sdk';
import type { StateName } from '@udon/provider-api';

import type { Account } from './account.ts';

/** A new one also gets the newest packages. Sail deletes the old one by itself. */
const KEPT_SECONDS = 2_592_000;
const ID_LENGTH = 24;

/** Finds the state that is saved for exactly this name. */
export async function findSaved(
  { appId, checkpoints, client }: Account,
  state: StateName,
): Promise<SailboxCheckpoint | undefined> {
  const [found] = await checkpoints.list({ app: appId, client, name: nameOf(state) });
  return found;
}

/** Saves the files. A project has one state, so the older ones go. */
export async function saveState(
  { appId, checkpoints, client }: Account,
  box: Sailbox,
  { signal, state }: { readonly signal: AbortSignal | undefined; readonly state: StateName },
): Promise<void> {
  signal?.throwIfAborted();
  // With the memory, a new sandbox starts in a few seconds. Without it, it is as slow as an empty one.
  const saved = await box.checkpoint({ name: nameOf(state), ttlSeconds: KEPT_SECONDS });
  if (signal?.aborted === true) {
    await saved.delete();
    signal.throwIfAborted();
  }
  const all = await checkpoints.list({ app: appId, client });
  const older = all.filter(
    ({ checkpointId, name }) =>
      checkpointId !== saved.checkpointId && name?.startsWith(projectOf(state)) === true,
  );
  await Promise.all(older.map(async (one) => one.delete()));
}

/** Sail must not learn the folders of the developer, so it gets only a mark for each project. */
function projectOf({ project }: StateName): string {
  return `udon-${hash(`${hostname()}\n${project}`)}-`;
}

function nameOf(state: StateName): string {
  return `${projectOf(state)}${hash(state.key)}`;
}

function hash(text: string): string {
  return new Bun.CryptoHasher('sha256').update(text).digest('hex').slice(0, ID_LENGTH);
}
