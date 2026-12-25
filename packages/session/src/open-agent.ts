import type { AgentSession } from '@earendil-works/pi-coding-agent';
import type { JobRecord } from '@udon/workspace';

import { createTools } from './commands.ts';
import { DecisionDesk } from './decision-desk.ts';
import { addDecisions } from './decision-tool.ts';
import { Decisions } from './decisions.ts';
import type { FoundSession } from './earlier.ts';
import type { OpenSessionOptions } from './options.ts';
import { openPi } from './pi.ts';
import type { Workplace } from './workplace.ts';

export interface AgentParts {
  readonly found: FoundSession;
  readonly onEvent: OpenSessionOptions['onEvent'];
  readonly place: Workplace;
  readonly record: JobRecord;
}

export interface OpenedAgent {
  readonly desk: DecisionDesk;
  readonly pi: AgentSession;
}

/** Opens the agent of a session, with the tools of its place and the one for its decisions. */
export async function openAgent(
  { home, mayGoOn, providers }: Pick<OpenSessionOptions, 'home' | 'mayGoOn' | 'providers'>,
  { found, onEvent, place, record }: AgentParts,
): Promise<OpenedAgent> {
  const { conversation, model, row } = found;
  const decisions = new Decisions({ onEvent, record, row });
  const work = { place, record, sessionId: row.id };
  const pi = await openPi({
    conversation,
    folder: place.folder,
    home,
    mayGoOn,
    model,
    onEvent,
    providers,
    repo: place.ownFolder,
    tools: addDecisions(createTools(work), decisions, place),
  });
  const options = { ...work, home, model, providers, repo: place.ownFolder };
  return { desk: new DecisionDesk(pi, decisions, options), pi };
}
