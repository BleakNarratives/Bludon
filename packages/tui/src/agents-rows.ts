import path from 'node:path';

import type { EarlierSession } from './backend.ts';
import { describeAway } from './call-question.ts';
import { namePlace } from './labels.ts';
import type { Row } from './list.ts';
import { toLine } from './text.ts';

/** What the developer must do comes first. */
const GROUPS = [
  { count: 'needs you', group: 'Needs you', states: ['asks', 'stopped'] },
  { count: 'ready', group: 'Ready to look at', states: ['ready'] },
  { count: 'working', group: 'Works now', states: ['works'] },
  { count: 'waiting', group: 'Waits for its turn', states: ['waits'] },
  { count: 'stopped', group: 'You stopped', states: ['halted'] },
] as const satisfies readonly {
  readonly count: string;
  readonly group: string;
  readonly states: readonly EarlierSession['state'][];
}[];

/** Says how many agents there are in each state. */
export function countAgents(sessions: readonly EarlierSession[], starting: number): string {
  const counts = GROUPS.flatMap(({ count, states }) => {
    const { length } = states.flatMap((state) => findIn(sessions, state));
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
  const rows = GROUPS.flatMap(({ group, states }) =>
    states.flatMap((state) => findIn(sessions, state).map((session) => createRow(group, session))),
  );
  const next = starting.map((task, index) => ({
    group: 'Starts',
    id: `starts ${index}`,
    isBusy: true,
    text: toLine(task),
  }));
  return [...(own === undefined ? [] : [createRow('Open here', own)]), ...rows, ...next];
}

function findIn(
  sessions: readonly EarlierSession[],
  state: EarlierSession['state'],
): readonly EarlierSession[] {
  return sessions.filter((session) => session.state === state);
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

/** It has work that the developer can stop. */
export function isBusy(session: EarlierSession | undefined): boolean {
  return session !== undefined && ['asks', 'waits', 'works'].includes(session.state);
}

/** What the developer can do with the chosen agent. */
export function describeKeys(session: EarlierSession | undefined): string {
  const keys = [
    ...(session?.question === undefined ? [] : ['ctrl+r answers']),
    'enter opens',
    ...(isBusy(session) ? ['ctrl+s stops'] : []),
    'ctrl+x deletes',
    ...(isBusy(session) ? [] : ['↑ ↓ chooses']),
  ];
  return keys.join('   ');
}

/** Empty when the agent asks nothing. */
export function describeQuestion(session: EarlierSession | undefined): string {
  return session?.question === undefined ? '' : describeAway(session.question);
}
