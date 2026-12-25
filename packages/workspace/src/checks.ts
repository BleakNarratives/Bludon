import type { Database } from 'bun:sqlite';

/** The last check of a session in a clean sandbox. */
export interface KeptChecks {
  readonly saveCheck: (sessionId: string, check: string) => void;
  /** Null when the session never had one. */
  readonly findCheck: (sessionId: string) => string | null;
}

export function createChecks(database: Database): KeptChecks {
  return {
    findCheck: (sessionId) =>
      database
        .query<{ last: string | null }, { sessionId: string }>(
          'SELECT last_check AS last FROM sessions WHERE id = $sessionId',
        )
        .get({ sessionId })?.last ?? null,
    saveCheck: (sessionId, check) => {
      database
        .query('UPDATE sessions SET last_check = $check WHERE id = $sessionId')
        .run({ check, sessionId });
    },
  };
}
