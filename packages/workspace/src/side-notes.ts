import type { Database } from 'bun:sqlite';

/** The notes about the work that the developer may have missed. */
export interface SideNotes {
  /** Keeps the note that waits in this session. Null when none waits. */
  readonly saveNote: (sessionId: string, note: string | null) => void;
  readonly findNote: (sessionId: string) => string | null;
  /** The developer read a note with this title, so it does not come again in the project. */
  readonly addReadNote: (project: string, title: string) => void;
  /** The titles of the last ones. */
  readonly readNotes: (project: string, count: number) => readonly string[];
}

export function createSideNotes(database: Database): SideNotes {
  return {
    addReadNote: (project, title) => {
      database
        .query('INSERT INTO read_notes (folder, title) VALUES ($project, $title)')
        .run({ project, title });
    },
    findNote: (sessionId) =>
      database
        .query<{ note: string | null }, { sessionId: string }>(
          'SELECT side_note AS note FROM sessions WHERE id = $sessionId',
        )
        .get({ sessionId })?.note ?? null,
    readNotes: (project, count) =>
      database
        .query<{ title: string }, { count: number; project: string }>(
          'SELECT title FROM read_notes WHERE folder = $project ORDER BY id DESC LIMIT $count',
        )
        .all({ count, project })
        .map(({ title }) => title),
    saveNote: (sessionId, note) => {
      database
        .query('UPDATE sessions SET side_note = $note WHERE id = $sessionId')
        .run({ note, sessionId });
    },
  };
}
