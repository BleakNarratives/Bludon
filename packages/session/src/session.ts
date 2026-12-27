import { STREAM_VERSION } from '@udon/events';
import { Holds, openRecord } from '@udon/workspace';

import { findOrStartSession } from './earlier.ts';
import { holdBack } from './hold-back.ts';
import { describeLeftovers, openBackground } from './leftovers.ts';
import { createSession } from './live-session.ts';
import { openAgent } from './open-agent.ts';
import { openWorkplace } from './open-workplace.ts';
import type { OpenSessionOptions, UdonSession } from './options.ts';
import { closePi } from './pi.ts';

/** Opens a new session, or an earlier one. This is the only way into the engine for a screen. */
export async function openSession(options: OpenSessionOptions): Promise<UdonSession> {
  await using resources = new AsyncDisposableStack();
  const record = resources.use(await openRecord(options.home));
  const found = findOrStartSession(record, options);
  const { isNew, model, row } = found;
  const holds = resources.use(new Holds(record));
  await holds.takeSession(row.id);
  const { onEvent, start } = holdBack(options.onEvent);
  const place = resources.use(await openWorkplace(options, { holds, onEvent, record, row }));
  const background = resources.use(await openBackground(row.id, place.runner, record));
  const { leftovers } = background;
  const keepServers = (): void => {
    background.keepServers();
    place.stayAwake();
  };

  const agent = await openAgent(options, { found, onEvent, place, record });
  const { jobs, outside, pi } = agent;
  resources.use(outside);
  resources.defer(async () => {
    holds.noteClosing();
    jobs.crew.close();
    await pi.abort();
    await closePi(pi);
  });

  start({
    folder: place.ownFolder,
    isCopy: place.isCopy,
    model,
    modelName: pi.model?.name ?? model,
    repo: row.repo,
    resumed: options.resume !== undefined,
    sandbox: place.sandbox,
    sessionId: row.id,
    type: 'session_opened',
    version: STREAM_VERSION,
  });
  for (const leftover of leftovers) {
    onEvent({ ...leftover, type: 'leftover_command' });
  }
  return createSession({
    ...agent,
    hasChecks: options.hasChecks ?? false,
    hasSideNotes: options.hasSideNotes ?? false,
    isNew,
    keepServers,
    notice: describeLeftovers(leftovers) + (place.notice ?? ''),
    onEvent,
    place,
    record,
    resources: resources.move(),
    row,
  });
}
