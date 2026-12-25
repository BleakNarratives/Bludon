import { createTools } from './commands.ts';
import { addDecisions } from './decision-tool.ts';
import type { Decisions } from './decisions.ts';
import type { Findings } from './findings.ts';
import type { Workplace } from './workplace.ts';

type Work = Parameters<typeof createTools>[0] & { readonly place: Workplace };

/** The tools of the place of a session, and the one for the decisions of its agent. */
export function createAgentTools(
  work: Work,
  decisions: Decisions,
  findings: Findings,
): ReturnType<typeof addDecisions> {
  return [...addDecisions(createTools(work), decisions, work.place), findings.tool];
}
