import { Database } from 'bun:sqlite';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

import { createChecks } from './checks.ts';
import type { KeptChecks } from './checks.ts';
import { createDecisions } from './decisions.ts';
import type { KeptDecisions } from './decisions.ts';
import { createLocks } from './locks.ts';
import type { Locks } from './locks.ts';
import { createProjectPlaces } from './project-places.ts';
import type { ProjectPlaces } from './project-places.ts';
import { RECORD_FORMAT, STEPS } from './record-tables.ts';
import { createSideNotes } from './side-notes.ts';
import type { SideNotes } from './side-notes.ts';
import { createTrust } from './trust.ts';
import type { Trust } from './trust.ts';

export { Holds } from './locks.ts';

export type { ProjectPlaces } from './project-places.ts';
export type { Trust } from './trust.ts';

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

/** `ready` means that the work ended. A session that `works` and has no process broke off. */
export type Away = 'ready' | 'works';

export interface CommandRow {
  readonly id: number;
  readonly command: string;
  readonly handle: string;
}

export interface JobRecord
  extends Disposable, KeptChecks, KeptDecisions, Locks, ProjectPlaces, SideNotes, Trust {
  readonly addSession: (session: SessionRow) => void;
  /** Forgets the session and all that belongs to it. */
  readonly dropSession: (id: string) => void;
  /** A session keeps its folder, but it can get another sandbox. */
  readonly saveJob: (sessionId: string, job: JobPlace) => void;
  /** The jobs of the sessions that nobody used since this time, in milliseconds. */
  readonly oldJobs: (before: number) => readonly OldJob[];
  readonly findJob: (sessionId: string) => JobPlace | null;
  readonly findSession: (id: string) => SessionRow | null;
  readonly latestSession: (repo: string) => SessionRow | null;
  /** Udon stopped the session without the developer, and this says why. */
  readonly noteStop: (id: string, reason: string) => void;
  /** That reason, until the next message. */
  readonly findStop: (id: string) => string | undefined;
  /** What the session does without a screen. Null when the developer came back. */
  readonly noteAway: (id: string, away: Away | null) => void;
  readonly findAway: (id: string) => Away | null;
  /** The sessions that work or worked without the developer, who has not looked yet. */
  readonly awaySessions: () => readonly (Pick<OldJob, 'usedAt'> & SessionRow)[];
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
    ...createChecks(database),
    ...createDecisions(database),
    ...createJobs(database),
    ...createLimits(database),
    ...createLocks(folder),
    ...createProjectPlaces(database),
    ...createServers(database),
    ...createSideNotes(database),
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
        .query('UPDATE sessions SET used_at = $now, stop_reason = NULL WHERE id = $id')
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

function createLimits(
  database: Database,
): Pick<JobRecord, 'awaySessions' | 'findAway' | 'findStop' | 'noteAway' | 'noteStop'> {
  return {
    awaySessions: () =>
      database
        .query<Pick<OldJob, 'usedAt'> & SessionRow, []>(
          'SELECT id, repo, model, transcript, used_at AS usedAt FROM sessions WHERE away IS NOT NULL OR stop_reason IS NOT NULL ORDER BY used_at DESC, rowid DESC',
        )
        .all(),
    findAway: (id) =>
      database
        .query<{ away: Away | null }, { id: string }>('SELECT away FROM sessions WHERE id = $id')
        .get({ id })?.away ?? null,
    findStop: (id) =>
      database
        .query<{ reason: string | null }, { id: string }>(
          'SELECT stop_reason AS reason FROM sessions WHERE id = $id',
        )
        .get({ id })?.reason ?? undefined,
    noteAway: (id, away) => {
      database.query('UPDATE sessions SET away = $away WHERE id = $id').run({ away, id });
    },
    noteStop: (id, reason) => {
      database
        .query('UPDATE sessions SET stop_reason = $reason WHERE id = $id')
        .run({ id, reason });
    },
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

function createJobs(
  database: Database,
): Pick<JobRecord, 'dropSession' | 'findJob' | 'oldJobs' | 'saveJob'> {
  return {
    dropSession: (id) => {
      database
        .transaction(() => {
          database.query('DELETE FROM commands WHERE session_id = $id').run({ id });
          database.query('DELETE FROM jobs WHERE session_id = $id').run({ id });
          database.query('DELETE FROM sessions WHERE id = $id').run({ id });
        })
        .immediate();
    },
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
