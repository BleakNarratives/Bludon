import type { Database } from 'bun:sqlite';

/** Where the developer wants the new sessions of a project. */
export interface ProjectPlaces {
  readonly findPlace: (project: string) => string | null;
  /** Null forgets it. */
  readonly savePlace: (project: string, place: string | null) => void;
}

export function createProjectPlaces(database: Database): ProjectPlaces {
  return {
    findPlace: (project) =>
      database
        .query<{ place: string }, { project: string }>(
          'SELECT place FROM project_places WHERE folder = $project',
        )
        .get({ project })?.place ?? null,
    savePlace: (project, place) => {
      if (place === null) {
        database.query('DELETE FROM project_places WHERE folder = $project').run({ project });
        return;
      }
      database
        .query('INSERT OR REPLACE INTO project_places (folder, place) VALUES ($project, $place)')
        .run({ place, project });
    },
  };
}
