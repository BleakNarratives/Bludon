import type { JobRecord } from '@udon/workspace';

import { createAgentTools } from './agent-tools.ts';
import type { AgentTools, WriterWork } from './agent-tools.ts';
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

export interface OpenedAgent
  extends OpenedPi, Pick<AgentTools, 'door' | 'memories' | 'outside' | 'readers'> {
  readonly desk: DecisionDesk;
  readonly findings: Findings;
  /** The agents that the project describes. */
  readonly jobs: ProjectWork;
  /** What an agent needs that writes a part of a fleet. */
  readonly writer: WriterWork;
}

/**
 * Opens the agent of a session, with the tools of its place and the one for its decisions. The
 * agents that watch it start here too.
 */
export async function openAgent(
  options: OpenSessionOptions,
  { found, onEvent, place, record }: AgentParts,
): Promise<OpenedAgent> {
  const { abilities, home, mayGoOn, memory, onRecipe, permission, providers } = options;
  const { conversation, model, row } = found;
  const decisions = new Decisions({ onEvent, record, row });
  const findings = new Findings();
  const file = await ProjectFile.open(row.repo, { dialog: onRecipe, record });
  const own = {
    home,
    mayGoOn,
    permission: place.sandbox === null ? permission : undefined,
    project: row.repo,
    providers,
    repo: place.ownFolder,
  };
  const writer = { ...own, place, record, sessionId: row.id };
  const { tools, ...opened } = createAgentTools(writer, {
    abilities,
    decisions,
    findings,
    fleet: {
      isThere: () => onRecipe?.isThere?.() === true,
      mode: options.startFleet ?? 'auto',
      save: async (rules, signal) => file.saveFleet(rules, signal),
    },
    memory,
  });
  const { pi, route } = await openPi({
    ...own,
    conversation,
    folder: place.folder,
    later: await listJobModels(row.repo),
    memory: await opened.memories.describe(),
    model,
    onEvent,
    tools,
  });
  opened.readers.connect(pi);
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
    ...opened,
    desk: new DecisionDesk(pi, decisions, { ...writer, memories: opened.memories, model }),
    findings,
    jobs,
    pi,
    route,
    writer,
  };
}
