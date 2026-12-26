import type { Database } from 'bun:sqlite';

/** What the developer allowed. */
export interface Trust {
  /** Each secret that a sandbox of the project ever got. Its value can still be in a file there. */
  readonly givenSecrets: (project: string) => readonly string[];
  readonly noteSecrets: (project: string, names: readonly string[]) => void;
  /** The developer allowed the recipe of the project in this folder. */
  readonly isTrusted: (project: string) => boolean;
  /** Udon opens these ports of a sandbox on this computer. They replace the ports from before. */
  readonly trust: (project: string, ports: readonly number[]) => void;
  readonly trustedPorts: (project: string) => readonly number[];
  /** The developer read this text. Only a recipe with the same text gets their secrets. */
  readonly trustText: (project: string, recipe: string) => void;
  readonly trustedText: (project: string) => string | null;
  /** The developer read this description of the jobs. Another text needs another yes. */
  readonly trustJobs: (project: string, text: string) => void;
  readonly trustedJobs: (project: string) => string | null;
  /** The developer does not want this check in the file of the project, so nobody asks again. */
  readonly refuseCheck: (project: string, name: string) => void;
  readonly isRefused: (project: string, name: string) => boolean;
}

export function createTrust(database: Database): Trust {
  return {
    ...createRefusedChecks(database),
    ...createTrustedJobs(database),
    givenSecrets: (project) =>
      database
        .query<{ name: string }, { project: string }>(
          'SELECT name FROM given_secrets WHERE folder = $project',
        )
        .all({ project })
        .map(({ name }) => name),
    isTrusted: (project) =>
      database
        .query<object, { project: string }>(
          'SELECT folder FROM trusted_projects WHERE folder = $project',
        )
        .get({ project }) !== null,
    noteSecrets: (project, names) => {
      for (const name of names) {
        database
          .query('INSERT OR IGNORE INTO given_secrets (folder, name) VALUES ($project, $name)')
          .run({ name, project });
      }
    },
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

function createRefusedChecks(database: Database): Pick<Trust, 'isRefused' | 'refuseCheck'> {
  return {
    isRefused: (project, name) =>
      database
        .query<object, { name: string; project: string }>(
          'SELECT name FROM refused_checks WHERE folder = $project AND name = $name',
        )
        .get({ name, project }) !== null,
    refuseCheck: (project, name) => {
      database
        .query('INSERT OR IGNORE INTO refused_checks (folder, name) VALUES ($project, $name)')
        .run({ name, project });
    },
  };
}

function createTrustedJobs(database: Database): Pick<Trust, 'trustedJobs' | 'trustJobs'> {
  return {
    trustJobs: (project, text) => {
      database
        .query('INSERT OR REPLACE INTO trusted_jobs (folder, text) VALUES ($project, $text)')
        .run({ project, text });
    },
    trustedJobs: (project) =>
      database
        .query<{ text: string }, { project: string }>(
          'SELECT text FROM trusted_jobs WHERE folder = $project',
        )
        .get({ project })?.text ?? null,
  };
}
