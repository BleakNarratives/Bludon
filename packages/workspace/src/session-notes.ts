import type { Database } from 'bun:sqlite';

import { createChecks } from './checks.ts';
import type { KeptChecks } from './checks.ts';
import { createDecisions } from './decisions.ts';
import type { KeptDecisions } from './decisions.ts';
import { createFlows } from './flows.ts';
import type { KeptFlows } from './flows.ts';
import { createSideNotes } from './side-notes.ts';
import type { SideNotes } from './side-notes.ts';

/** What Udon keeps about the work of a session, next to its conversation. */
export interface SessionNotes extends KeptChecks, KeptDecisions, KeptFlows, SideNotes {}

export function createSessionNotes(database: Database): SessionNotes {
  return {
    ...createChecks(database),
    ...createDecisions(database),
    ...createFlows(database),
    ...createSideNotes(database),
  };
}
