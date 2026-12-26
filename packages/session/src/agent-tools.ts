import { createTools } from './commands.ts';
import type { ToolOptions } from './commands.ts';
import { addDecisions } from './decision-tool.ts';
import type { Decisions } from './decisions.ts';
import type { Findings } from './findings.ts';
import type { PiOptions } from './pi.ts';

/** What an agent needs that writes a part of a room. */
export type WriterWork = Pick<PiOptions, 'home' | 'mayGoOn' | 'project' | 'providers' | 'repo'> &
  ToolOptions;

/** The tools of the place of a session, and the one for the decisions of its agent. */
export function createAgentTools(
  work: ToolOptions,
  decisions: Decisions,
  findings: Findings,
): ReturnType<typeof addDecisions> {
  return [...addDecisions(createTools(work), decisions, work.place), findings.tool];
}
