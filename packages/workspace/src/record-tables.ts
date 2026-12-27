/** Raise this when the tables change. An older Udon then refuses the record, so it cannot damage it. */
export const RECORD_FORMAT = 21;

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

/** The other computers that may get the files of a project. */
const REMOTE_PLACES = `
  CREATE TABLE remote_places (
    folder TEXT NOT NULL,
    provider TEXT NOT NULL,
    PRIMARY KEY (folder, provider)
  ) STRICT;
`;

/** Why Udon stopped the session without the developer. NULL after the next message. */
const LIMITS = 'ALTER TABLE sessions ADD COLUMN stop_reason TEXT';

/** What the session does without a screen, or did. NULL after the developer has looked. */
const AWAY = "ALTER TABLE sessions ADD COLUMN away TEXT CHECK (away IN ('works', 'ready'))";

/** The note that waits for the developer, and the titles of those that they have read. */
const SIDE_NOTES = `
  ALTER TABLE sessions ADD COLUMN side_note TEXT;
  CREATE TABLE read_notes (
    id INTEGER PRIMARY KEY,
    folder TEXT NOT NULL,
    title TEXT NOT NULL
  ) STRICT;
`;

/** What the agent decided without the developer. NULL when there was nothing. */
const DECISIONS = 'ALTER TABLE sessions ADD COLUMN decisions TEXT';

/** The last check in a clean sandbox. NULL when there was none. */
const CHECKS = 'ALTER TABLE sessions ADD COLUMN last_check TEXT';

/** The jobs of a project that the developer read and allowed. */
const TRUSTED_JOBS =
  'CREATE TABLE trusted_jobs (folder TEXT PRIMARY KEY, text TEXT NOT NULL) STRICT';

/** How far the flow of jobs is, and what each job reported. NULL when there was none. */
const FLOWS = 'ALTER TABLE sessions ADD COLUMN flow TEXT';

/** A name can come before the session has a row, so this is a table of its own. */
const NAMES = 'CREATE TABLE session_names (session_id TEXT PRIMARY KEY, name TEXT NOT NULL) STRICT';

/** The checks that the developer does not want in the file of the project. */
const REFUSED_CHECKS = `
  CREATE TABLE refused_checks (
    folder TEXT NOT NULL,
    name TEXT NOT NULL,
    PRIMARY KEY (folder, name)
  ) STRICT;
`;

/** The projects whose developer knows by now that `/setup` writes a recipe. */
const SETUP_HINTS = 'CREATE TABLE setup_hints (folder TEXT PRIMARY KEY) STRICT';

/** What a check said about a commit in a clean sandbox. */
const PROOFS = `
  CREATE TABLE proofs (
    folder TEXT NOT NULL,
    commit_id TEXT NOT NULL,
    name TEXT NOT NULL,
    proof TEXT NOT NULL,
    made_at INTEGER NOT NULL,
    PRIMARY KEY (folder, commit_id, name)
  ) STRICT;
`;

export const STEPS = [
  TABLES,
  JOBS,
  SERVERS,
  LOCAL_FOLDERS,
  TRUST,
  TRUSTED_PORTS,
  TRUSTED_TEXT,
  PROJECTS,
  RECIPES,
  REMOTE_PLACES,
  LIMITS,
  AWAY,
  SIDE_NOTES,
  DECISIONS,
  CHECKS,
  TRUSTED_JOBS,
  FLOWS,
  NAMES,
  REFUSED_CHECKS,
  SETUP_HINTS,
  PROOFS,
] as const;
