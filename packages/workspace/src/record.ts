import { Database } from "bun:sqlite";
import { mkdir } from "node:fs/promises";
import path from "node:path";

/** Raise this when the tables change. An older Udon then refuses the record, so it cannot damage it. */
const RECORD_FORMAT = 1;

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

export interface SessionRow {
  readonly id: string;
  /** The model as the developer wrote it, for example `fake/scripted`. */
  readonly model: string;
  readonly repo: string;
  /** The conversation file. Pi creates it with the first message, so it can be missing. */
  readonly transcript: string;
}

export interface UnfinishedCommand {
  readonly id: number;
  readonly command: string;
  readonly handle: string;
}

export interface JobRecord extends Disposable {
  readonly addSession: (session: SessionRow) => void;
  readonly findSession: (id: string) => SessionRow | null;
  readonly latestSession: (repo: string) => SessionRow | null;
  /** Makes this the latest session of its repository. */
  readonly noteUse: (id: string) => void;
  /** Holds the session until the lock is disposed or this process dies. Throws when another Udon has it. */
  readonly lockSession: (id: string) => Disposable;
  readonly startCommand: (sessionId: string, command: string, handle: string) => number;
  /** The exit code is null when the command did not finish by itself. */
  readonly endCommand: (id: number, exitCode: number | null) => void;
  readonly unfinishedCommands: (sessionId: string) => readonly UnfinishedCommand[];
}

/** Opens the record of all sessions in `home`, and creates it the first time. */
export async function openRecord(home: string): Promise<JobRecord> {
  const folder = path.join(home, "state");
  await mkdir(folder, { mode: 0o700, recursive: true });
  const database = new Database(path.join(folder, "record.db"), { create: true, strict: true });
  try {
    database.run("PRAGMA busy_timeout = 5000");
    database.run("PRAGMA journal_mode = WAL");
    database.run("PRAGMA foreign_keys = ON");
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
        .query<{ format: number }, []>("SELECT user_version AS format FROM pragma_user_version")
        .get();
      const format = row?.format ?? 0;
      if (format === RECORD_FORMAT) {
        return;
      }
      if (format !== 0) {
        throw new Error(
          `The record has format ${format}, but this Udon knows only format ${RECORD_FORMAT}. Use the Udon version that wrote it, or set UDON_HOME to another folder.`,
        );
      }
      database.run(TABLES);
      database.run(`PRAGMA user_version = ${RECORD_FORMAT}`);
    })
    .immediate();
}

function createRecord(database: Database, folder: string): JobRecord {
  const columns = "id, repo, model, transcript";
  return {
    addSession: ({ id, model, repo, transcript }) => {
      database
        .query(
          "INSERT INTO sessions (id, repo, model, transcript, used_at) VALUES ($id, $repo, $model, $transcript, $now)",
        )
        .run({ id, model, now: Date.now(), repo, transcript });
    },
    endCommand: (id, exitCode) => {
      database
        .query("UPDATE commands SET exit_code = $exitCode, ended_at = $now WHERE id = $id")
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
    lockSession: (id) => lock(path.join(folder, `${id}.lock`)),
    noteUse: (id) => {
      database
        .query("UPDATE sessions SET used_at = $now WHERE id = $id")
        .run({ id, now: Date.now() });
    },
    startCommand: (sessionId, command, handle) => {
      const { lastInsertRowid } = database
        .query(
          "INSERT INTO commands (session_id, command, handle) VALUES ($sessionId, $command, $handle)",
        )
        .run({ command, handle, sessionId });
      return Number(lastInsertRowid);
    },
    [Symbol.dispose]: () => {
      database.close();
    },
    unfinishedCommands: (sessionId) =>
      database
        .query<UnfinishedCommand, { sessionId: string }>(
          "SELECT id, command, handle FROM commands WHERE session_id = $sessionId AND ended_at IS NULL ORDER BY id",
        )
        .all({ sessionId }),
  };
}

/** The system frees an SQLite lock when its process dies, so a crash never leaves a session locked. */
function lock(file: string): Disposable {
  const database = new Database(file, { create: true });
  try {
    database.run("BEGIN EXCLUSIVE");
  } catch (error) {
    database.close();
    throw new Error("Another Udon has this session open.", { cause: error });
  }
  return {
    [Symbol.dispose]: () => {
      database.close();
    },
  };
}
