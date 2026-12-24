import type { Database } from 'bun:sqlite';

/** What the developer allowed. */
export interface Trust {
  /** The developer allowed the recipe of the project in this folder. */
  readonly isTrusted: (project: string) => boolean;
  /** Udon opens these ports of a sandbox on this computer. They replace the ports from before. */
  readonly trust: (project: string, ports: readonly number[]) => void;
  readonly trustedPorts: (project: string) => readonly number[];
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
    trustedPorts: (project) =>
      database
        .query<{ port: number }, { project: string }>(
          'SELECT port FROM trusted_ports WHERE folder = $project',
        )
        .all({ project })
        .map(({ port }) => port),
  };
}
