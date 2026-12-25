import type { AgentSession } from '@earendil-works/pi-coding-agent';
import type { JobRecord } from '@udon/workspace';

import { createAgentTools } from './agent-tools.ts';
import { DecisionDesk } from './decision-desk.ts';
import { Decisions } from './decisions.ts';
import type { FoundSession } from './earlier.ts';
import type { OpenSessionOptions } from './options.ts';
import { openPi } from './pi.ts';
import { openCrew } from './project-jobs.ts';
import type { Crew } from './project-jobs.ts';
import type { Workplace } from './workplace.ts';

export interface AgentParts {
  readonly found: FoundSession;
  readonly onEvent: OpenSessionOptions['onEvent'];
  readonly place: Workplace;
  readonly record: JobRecord;
}

export interface OpenedAgent {
  readonly crew: Crew;
  readonly desk: DecisionDesk;
  readonly pi: AgentSession;
}

/**
 * Opens the agent of a session, with the tools of its place and the one for its decisions. The
 * agents that watch it start here too.
 */
export async function openAgent(
  {
    home,
    mayGoOn,
    onRecipe,
    providers,
  }: Pick<OpenSessionOptions, 'home' | 'mayGoOn' | 'onRecipe' | 'providers'>,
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
    project: row.repo,
    providers,
    repo: place.ownFolder,
    tools: createAgentTools(work, decisions),
  });
  const options = {
    ...work,
    home,
    model,
    project: row.repo,
    providers,
    repo: place.ownFolder,
  };
  const crew = await openCrew({
    dialog: onRecipe,
    home,
    onEvent,
    pi,
    providers,
    record,
    repo: row.repo,
  });
  return { crew, desk: new DecisionDesk(pi, decisions, options), pi };
}
