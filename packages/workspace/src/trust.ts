import type { Database } from 'bun:sqlite';

/** What the developer allowed. */
export interface Trust {
  /** The developer allowed the recipe of the project in this folder. */
  readonly isTrusted: (project: string) => boolean;
  /** Udon opens these ports of a sandbox on this computer. They replace the ports from before. */
  readonly trust: (project: string, ports: readonly number[]) => void;
  readonly trustedPorts: (project: string) => readonly number[];
  /** The developer read this text. Only a recipe with the same text gets their secrets. */
  readonly trustText: (project: string, recipe: string) => void;
  readonly trustedText: (project: string) => string | null;
}

export function createTrust(database: Database): Trust {
  return {
    isTrusted: (project) =>
      database
        .query<object, { project: string }>(
          'SELECT folder FROM trusted_projects WHERE folder = $project',
        )
        .get({ project }) !== null,
    trust: (project, ports) => {
      database
        .transaction(() => {
          database
            .query('INSERT OR IGNORE INTO trusted_projects (folder) VALUES ($project)')
            .run({ project });
          database.query('DELETE FROM trusted_ports WHERE folder = $project').run({ project });
          for (const port of new Set(ports)) {
            database
              .query('INSERT INTO trusted_ports (folder, port) VALUES ($project, $port)')
              .run({ port, project });
          }
        })
        .immediate();
    },
    trustText: (project, recipe) => {
      database
        .query('UPDATE trusted_projects SET recipe = $recipe WHERE folder = $project')
        .run({ project, recipe });
    },
    trustedPorts: (project) =>
      database
        .query<{ port: number }, { project: string }>(
          'SELECT port FROM trusted_ports WHERE folder = $project',
        )
        .all({ project })
        .map(({ port }) => port),
    trustedText: (project) =>
      database
        .query<{ recipe: string | null }, { project: string }>(
          'SELECT recipe FROM trusted_projects WHERE folder = $project',
        )
        .get({ project })?.recipe ?? null,
  };
}
