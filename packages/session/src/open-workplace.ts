import type { JobRecord, SessionRow } from '@udon/workspace';

import type { OpenSessionOptions } from './options.ts';
import { openOwnFolder, openSandboxPlace } from './workplace.ts';
import type { Workplace } from './workplace.ts';

/** An earlier session stays where it was. */
export async function openWorkplace(
  { home, runner, sandbox, sandboxes }: OpenSessionOptions,
  {
    onEvent,
    record,
    row,
  }: {
    readonly onEvent: OpenSessionOptions['onEvent'];
    readonly record: JobRecord;
    readonly row: SessionRow;
  },
): Promise<Workplace> {
  const isEarlier = record.findSession(row.id) !== null;
  const name = isEarlier ? record.findJob(row.id)?.provider : sandbox;
  if (name === undefined) {
    return openOwnFolder(row.repo, runner);
  }
  const provider = sandboxes.find((one) => one.name === name);
  if (provider === undefined) {
    const known = sandboxes.map((one) => one.name).join(', ');
    throw new Error(`Udon does not know the sandbox "${name}". It knows: ${known}.`);
  }
  return openSandboxPlace({ home, onEvent, provider, record, repo: row.repo, sessionId: row.id });
}
