import type { Database } from 'bun:sqlite';

/** The flow of jobs of a session. It goes on after a restart. */
export interface KeptFlows {
  readonly saveFlow: (sessionId: string, flow: string) => void;
  readonly findFlow: (sessionId: string) => string | null;
}

export function createFlows(database: Database): KeptFlows {
  return {
    findFlow: (sessionId) =>
      database
        .query<{ flow: string | null }, { sessionId: string }>(
          'SELECT flow FROM sessions WHERE id = $sessionId',
        )
        .get({ sessionId })?.flow ?? null,
    saveFlow: (sessionId, flow) => {
      database
        .query('UPDATE sessions SET flow = $flow WHERE id = $sessionId')
        .run({ flow, sessionId });
    },
  };
}
