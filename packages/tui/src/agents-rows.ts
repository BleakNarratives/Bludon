import path from 'node:path';

import type { EarlierSession } from './backend.ts';
import { namePlace } from './labels.ts';
import type { Row } from './list.ts';
import { toLine } from './text.ts';

/** What the developer must do comes first. */
const GROUPS = [
  { count: 'needs you', group: 'Needs you', state: 'stopped' },
  { count: 'ready', group: 'Ready to look at', state: 'ready' },
  { count: 'working', group: 'Works now', state: 'works' },
  { count: 'waiting', group: 'Waits for its turn', state: 'waits' },
] as const satisfies readonly {
  readonly count: string;
  readonly group: string;
  readonly state: EarlierSession['state'];
}[];

/** Says how many agents there are in each state. */
export function countAgents(sessions: readonly EarlierSession[], starting: number): string {
  const counts = GROUPS.flatMap(({ count, state }) => {
    const { length } = sessions.filter((session) => session.state === state);
    return length === 0 ? [] : [`${length} ${count}`];
  });
  return [...counts, ...(starting === 0 ? [] : [`${starting} starting`])].join(' · ');
}

export interface OtherAgents {
  /** The session behind this screen. */
  readonly own: EarlierSession | undefined;
  readonly starting: readonly string[];
}

/** The session of the developer, the agents by state, and then the tasks whose agents are not there yet. */
export function createAgentRows(
  sessions: readonly EarlierSession[],
  { own, starting }: OtherAgents,
): readonly Row[] {
  const rows = GROUPS.flatMap(({ group, state }) =>
    sessions
      .filter((session) => session.state === state)
      .map((session) => createRow(group, session)),
  );
  const next = starting.map((task, index) => ({
    group: 'Starts',
    id: `starts ${index}`,
    isBusy: true,
    text: toLine(task),
  }));
  return [...(own === undefined ? [] : [createRow('Open here', own)]), ...rows, ...next];
}

function createRow(group: string, session: EarlierSession): Row {
  return {
    group,
    hint: `${path.basename(session.folder)}   ${namePlace(session)}`,
    id: session.id,
    isBusy: session.state === 'works',
    text: toLine(session.title) || 'no text',
  };
}
