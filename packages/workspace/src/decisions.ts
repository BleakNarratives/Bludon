import type { Database } from 'bun:sqlite';

/** What the agent decided without the developer. */
export interface KeptDecisions {
  readonly saveDecisions: (sessionId: string, decisions: string) => void;
  /** Null when the session never had one. */
  readonly findDecisions: (sessionId: string) => string | null;
}

export function createDecisions(database: Database): KeptDecisions {
  return {
    findDecisions: (sessionId) =>
      database
        .query<{ decisions: string | null }, { sessionId: string }>(
          'SELECT decisions FROM sessions WHERE id = $sessionId',
        )
        .get({ sessionId })?.decisions ?? null,
    saveDecisions: (sessionId, decisions) => {
      database
        .query('UPDATE sessions SET decisions = $decisions WHERE id = $sessionId')
        .run({ decisions, sessionId });
    },
  };
}
