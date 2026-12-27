import type { Database } from 'bun:sqlite';

/** Where the developer wants the new sessions of a project. */
export interface ProjectPlaces {
  /** The project has a recipe, or it had one. An agent can delete the file, but not this. */
  readonly hadRecipe: (project: string) => boolean;
  readonly noteRecipe: (project: string) => void;
  /** Gives true only the first time for each project. */
  readonly takeSetupHint: (project: string) => boolean;
  /** The files of the project may go to this provider, which is another computer. */
  readonly mayGoTo: (project: string, provider: string) => boolean;
  readonly noteMayGoTo: (project: string, provider: string) => void;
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
    hadRecipe: (project) =>
      database
        .query<{ folder: string }, { project: string }>(
          `SELECT folder FROM recipe_projects WHERE folder = $project
           UNION SELECT folder FROM trusted_projects WHERE folder = $project`,
        )
        .get({ project }) !== null,
    mayGoTo: (project, provider) =>
      database
        .query<{ folder: string }, { project: string; provider: string }>(
          'SELECT folder FROM remote_places WHERE folder = $project AND provider = $provider',
        )
        .get({ project, provider }) !== null,
    noteMayGoTo: (project, provider) => {
      database
        .query(
          'INSERT OR IGNORE INTO remote_places (folder, provider) VALUES ($project, $provider)',
        )
        .run({ project, provider });
    },
    noteRecipe: (project) => {
      database
        .query('INSERT OR IGNORE INTO recipe_projects (folder) VALUES ($project)')
        .run({ project });
    },
    savePlace: (project, place) => {
      if (place === null) {
        database.query('DELETE FROM project_places WHERE folder = $project').run({ project });
        return;
      }
      database
        .query('INSERT OR REPLACE INTO project_places (folder, place) VALUES ($project, $place)')
        .run({ place, project });
    },
    takeSetupHint: (project) =>
      database
        .query('INSERT OR IGNORE INTO setup_hints (folder) VALUES ($project)')
        .run({ project }).changes > 0,
  };
}
