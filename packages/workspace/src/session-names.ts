import type { Database } from 'bun:sqlite';

/** The names that the developer gave to sessions. */
export interface SessionNames {
  /** Empty when the session has no name. */
  readonly findName: (sessionId: string) => string;
  /** An empty name takes the old one away. */
  readonly saveName: (sessionId: string, name: string) => void;
}

export function createSessionNames(database: Database): SessionNames {
  return {
    findName: (sessionId) =>
      database
        .query<{ name: string }, { sessionId: string }>(
          'SELECT name FROM session_names WHERE session_id = $sessionId',
        )
        .get({ sessionId })?.name ?? '',
    saveName: (sessionId, name) => {
      if (name === '') {
        database
          .query('DELETE FROM session_names WHERE session_id = $sessionId')
          .run({ sessionId });
        return;
      }
      database
        .query('INSERT OR REPLACE INTO session_names (session_id, name) VALUES ($sessionId, $name)')
        .run({ name, sessionId });
    },
  };
}
