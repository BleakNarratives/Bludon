import { Database } from 'bun:sqlite';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

import { createLocks } from './locks.ts';
import type { Locks } from './locks.ts';
import { createProjectPlaces } from './project-places.ts';
import type { ProjectPlaces } from './project-places.ts';
import { createTrust } from './trust.ts';
import type { Trust } from './trust.ts';

export type { ProjectPlaces } from './project-places.ts';
export type { Trust } from './trust.ts';

/** Raise this when the tables change. An older Udon then refuses the record, so it cannot damage it. */
const RECORD_FORMAT = 9;

const TABLES = `
  CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    repo TEXT NOT NULL,
    model TEXT NOT NULL,
    transcript TEXT NOT NULL,
    used_at INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE commands (
    id INTEGER PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions (id),
    command TEXT NOT NULL,
    handle TEXT NOT NULL,
    exit_code INTEGER,
    ended_at INTEGER
  ) STRICT;
  CREATE INDEX unfinished_commands ON commands (session_id) WHERE ended_at IS NULL;
`;

const JOBS = `
  CREATE TABLE jobs (
    session_id TEXT PRIMARY KEY REFERENCES sessions (id),
    folder TEXT NOT NULL,
    provider TEXT NOT NULL,
    sandbox TEXT NOT NULL
  ) STRICT;
`;
/** What is left of an ended command. NULL when nobody has looked. */
const SERVERS = `
  ALTER TABLE commands ADD COLUMN rest TEXT CHECK (rest IN ('nothing', 'stopped'));
  CREATE INDEX open_commands ON commands (session_id) WHERE rest IS NOT 'nothing';
`;
/** What brings a record from one format to the next. A new record runs all of them. */
/** `local` was a plain folder. Now it picks a container engine. */
const LOCAL_FOLDERS = "UPDATE jobs SET provider = 'local:folder' WHERE provider = 'local'";

/** The projects whose recipe the developer allowed. */
const TRUST = 'CREATE TABLE trusted_projects (folder TEXT PRIMARY KEY) STRICT';

/** The ports of the servers in that recipe. The agent can change the recipe later, but not these. */
const TRUSTED_PORTS = `
  CREATE TABLE trusted_ports (
    folder TEXT NOT NULL REFERENCES trusted_projects (folder),
    port INTEGER NOT NULL,
    PRIMARY KEY (folder, port)
  ) STRICT;
`;

/** The text that the developer read. NULL when they said yes without it. */
const TRUSTED_TEXT = 'ALTER TABLE trusted_projects ADD COLUMN recipe TEXT';

/** The names of the secrets that a sandbox got, and where the developer wants new sessions. */
const PROJECTS = `
  CREATE TABLE given_secrets (
    folder TEXT NOT NULL,
    name TEXT NOT NULL,
    PRIMARY KEY (folder, name)
  ) STRICT;
  CREATE TABLE project_places (folder TEXT PRIMARY KEY, place TEXT NOT NULL) STRICT;
`;

/** The projects where Udon saw a recipe. */
const RECIPES = 'CREATE TABLE recipe_projects (folder TEXT PRIMARY KEY) STRICT';

const STEPS = [
  TABLES,
  JOBS,
  SERVERS,
  LOCAL_FOLDERS,
  TRUST,
  TRUSTED_PORTS,
  TRUSTED_TEXT,
  PROJECTS,
  RECIPES,
] as const;

export interface SessionRow {
  readonly id: string;
  /** The model as the developer wrote it, for example `fake/scripted`. */
  readonly model: string;
  readonly repo: string;
  /** The conversation file. Pi creates it with the first message, so it can be missing. */
  readonly transcript: string;
}

/** Where a session works that does not work in the folder of the developer. */
export interface JobPlace {
  /** The files of the job on this computer. */
  readonly folder: string;
  readonly provider: string;
  /** The id that the provider knows. Empty after Udon deleted an old sandbox. */
  readonly sandbox: string;
}

export interface OldJob extends JobPlace {
  readonly sessionId: string;
  /** The folder where the developer started the session. */
  readonly repo: string;
  /** In milliseconds. */
  readonly usedAt: number;
}

export interface CommandRow {
  readonly id: number;
  readonly command: string;
  readonly handle: string;
}

export interface JobRecord extends Disposable, Locks, ProjectPlaces, Trust {
  readonly addSession: (session: SessionRow) => void;
  /** A session keeps its folder, but it can get another sandbox. */
  readonly saveJob: (sessionId: string, job: JobPlace) => void;
  /** The jobs of the sessions that nobody used since this time, in milliseconds. */
  readonly oldJobs: (before: number) => readonly OldJob[];
  readonly findJob: (sessionId: string) => JobPlace | null;
  readonly findSession: (id: string) => SessionRow | null;
  readonly latestSession: (repo: string) => SessionRow | null;
  /** Makes this the latest session of its repository. */
  readonly noteUse: (id: string) => void;
  readonly startCommand: (sessionId: string, command: string, handle: string) => number;
  /** The exit code is null when the command did not finish by itself. */
  readonly endCommand: (id: number, exitCode: number | null) => void;
  /** The ended commands that can still have something in the background. */
  readonly endedCommands: (sessionId: string) => readonly CommandRow[];
  /** Nothing of the command runs any more. `isStopped` says that Udon stopped something. */
  readonly closeCommand: (id: number, isStopped: boolean) => void;
  /** The commands that left something that Udon stopped, until `forgetServers`. */
  readonly stoppedServers: (sessionId: string) => readonly string[];
  readonly forgetServers: (sessionId: string) => void;
  readonly unfinishedCommands: (sessionId: string) => readonly CommandRow[];
}

/** Opens the record of all sessions in `home`, and creates it the first time. */
export async function openRecord(home: string): Promise<JobRecord> {
  const folder = path.join(home, 'state');
  await mkdir(folder, { mode: 0o700, recursive: true });
  const database = new Database(path.join(folder, 'record.db'), { create: true, strict: true });
  try {
    database.run('PRAGMA busy_timeout = 5000');
    database.run('PRAGMA journal_mode = WAL');
    database.run('PRAGMA foreign_keys = ON');
    prepareTables(database);
  } catch (error) {
    database.close();
    throw error;
  }
  return createRecord(database, folder);
}

function prepareTables(database: Database): void {
  database
    .transaction(() => {
      const row = database
        .query<{ format: number }, []>('SELECT user_version AS format FROM pragma_user_version')
        .get();
      const format = row?.format ?? 0;
      if (format === RECORD_FORMAT) {
        return;
      }
      if (format > RECORD_FORMAT) {
        throw new Error(
          `The record has format ${format}, but this Udon knows only format ${RECORD_FORMAT}. Use the Udon version that wrote it, or set UDON_HOME to another folder.`,
        );
      }
      for (const step of STEPS.slice(format)) {
        database.run(step);
      }
      database.run(`PRAGMA user_version = ${RECORD_FORMAT}`);
    })
    .immediate();
}

function createRecord(database: Database, folder: string): JobRecord {
  const columns = 'id, repo, model, transcript';
  return {
    ...createJobs(database),
    ...createLocks(folder),
    ...createProjectPlaces(database),
    ...createServers(database),
    ...createTrust(database),
    addSession: ({ id, model, repo, transcript }) => {
      database
        .query(
          'INSERT INTO sessions (id, repo, model, transcript, used_at) VALUES ($id, $repo, $model, $transcript, $now)',
        )
        .run({ id, model, now: Date.now(), repo, transcript });
    },
    endCommand: (id, exitCode) => {
      database
        .query('UPDATE commands SET exit_code = $exitCode, ended_at = $now WHERE id = $id')
        .run({ exitCode, id, now: Date.now() });
    },
    findSession: (id) =>
      database
        .query<SessionRow, { id: string }>(`SELECT ${columns} FROM sessions WHERE id = $id`)
        .get({ id }),
    latestSession: (repo) =>
      database
        .query<SessionRow, { repo: string }>(
          `SELECT ${columns} FROM sessions WHERE repo = $repo ORDER BY used_at DESC, rowid DESC LIMIT 1`,
        )
        .get({ repo }),
    noteUse: (id) => {
      database
        .query('UPDATE sessions SET used_at = $now WHERE id = $id')
        .run({ id, now: Date.now() });
    },
    startCommand: (sessionId, command, handle) => {
      const { lastInsertRowid } = database
        .query(
          'INSERT INTO commands (session_id, command, handle) VALUES ($sessionId, $command, $handle)',
        )
        .run({ command, handle, sessionId });
      return Number(lastInsertRowid);
    },
    [Symbol.dispose]: () => {
      database.close();
    },
    unfinishedCommands: (sessionId) =>
      database
        .query<CommandRow, { sessionId: string }>(
          'SELECT id, command, handle FROM commands WHERE session_id = $sessionId AND ended_at IS NULL ORDER BY id',
        )
        .all({ sessionId }),
  };
}

function createServers(
  database: Database,
): Pick<JobRecord, 'closeCommand' | 'endedCommands' | 'forgetServers' | 'stoppedServers'> {
  return {
    closeCommand: (id, isStopped) => {
      database
        .query('UPDATE commands SET rest = $rest WHERE id = $id')
        .run({ id, rest: isStopped ? 'stopped' : 'nothing' });
    },
    endedCommands: (sessionId) =>
      database
        .query<CommandRow, { sessionId: string }>(
          'SELECT id, command, handle FROM commands WHERE session_id = $sessionId AND ended_at IS NOT NULL AND rest IS NULL ORDER BY id',
        )
        .all({ sessionId }),
    forgetServers: (sessionId) => {
      database
        .query(
          "UPDATE commands SET rest = 'nothing' WHERE session_id = $sessionId AND rest = 'stopped'",
        )
        .run({ sessionId });
    },
    stoppedServers: (sessionId) =>
      database
        .query<{ command: string }, { sessionId: string }>(
          "SELECT command FROM commands WHERE session_id = $sessionId AND rest = 'stopped' ORDER BY id",
        )
        .all({ sessionId })
        .map(({ command }) => command),
  };
}

function createJobs(database: Database): Pick<JobRecord, 'findJob' | 'oldJobs' | 'saveJob'> {
  return {
    findJob: (sessionId) =>
      database
        .query<JobPlace, { sessionId: string }>(
          'SELECT folder, provider, sandbox FROM jobs WHERE session_id = $sessionId',
        )
        .get({ sessionId }),
    oldJobs: (before) =>
      database
        .query<OldJob, { before: number }>(
          'SELECT session_id AS sessionId, repo, used_at AS usedAt, folder, provider, sandbox FROM jobs JOIN sessions ON id = session_id WHERE used_at < $before ORDER BY used_at',
        )
        .all({ before }),
    saveJob: (sessionId, { folder: place, provider, sandbox }) => {
      database
        .query(
          'INSERT OR REPLACE INTO jobs (session_id, folder, provider, sandbox) VALUES ($sessionId, $place, $provider, $sandbox)',
        )
        .run({ place, provider, sandbox, sessionId });
    },
  };
}
