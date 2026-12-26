import type { JobRecord } from '@udon/workspace';

import { createAgentTools } from './agent-tools.ts';
import type { WriterWork } from './agent-tools.ts';
import { DecisionDesk } from './decision-desk.ts';
import { Decisions } from './decisions.ts';
import type { FoundSession } from './earlier.ts';
import { Findings } from './findings.ts';
import type { OpenSessionOptions } from './options.ts';
import { openPi } from './pi.ts';
import type { OpenedPi } from './pi.ts';
import { listJobModels, ProjectFile, ProjectWork } from './project-jobs.ts';
import type { Workplace } from './workplace.ts';

export interface AgentParts {
  readonly found: FoundSession;
  readonly onEvent: OpenSessionOptions['onEvent'];
  readonly place: Workplace;
  readonly record: JobRecord;
}

export interface OpenedAgent extends OpenedPi {
  readonly desk: DecisionDesk;
  readonly findings: Findings;
  /** The agents that the project describes. */
  readonly jobs: ProjectWork;
  /** What an agent needs that writes a part of a room. */
  readonly writer: WriterWork;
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
  const findings = new Findings();
  const work = { place, record, sessionId: row.id };
  const file = await ProjectFile.open(row.repo, { dialog: onRecipe, record });
  const { pi, route } = await openPi({
    conversation,
    folder: place.folder,
    home,
    later: await listJobModels(row.repo),
    mayGoOn,
    model,
    onEvent,
    project: row.repo,
    providers,
    repo: place.ownFolder,
    tools: createAgentTools(work, {
      decisions,
      findings,
      saveRoom: async (rules, signal) => file.saveRoom(rules, signal),
    }),
  });
  const options = {
    ...work,
    home,
    project: row.repo,
    providers,
    repo: place.ownFolder,
  };
  const jobs = await ProjectWork.open({
    dialog: onRecipe,
    file,
    home,
    onEvent,
    pi,
    providers,
    record,
    repo: row.repo,
  });
  return {
    desk: new DecisionDesk(pi, decisions, { ...options, model }),
    findings,
    jobs,
    pi,
    route,
    writer: { ...options, mayGoOn },
  };
}
