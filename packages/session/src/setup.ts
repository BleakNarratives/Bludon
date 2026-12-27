import { findJobsFile, NEW_PROJECT_CONFIG } from '@udon/config';
import { openRecord } from '@udon/workspace';

/** The order for an agent in a project without a recipe. The project and the tool say the rest. */
export const SETUP_MESSAGE = `Write the recipe of this project, so that an empty sandbox can run it. Prove it with the tool prove_recipe, which also saves it. Do not change anything else in the project.

First look at what the project says about itself. Do not guess: CI workflows are often the best source, because they set up an empty machine. Then Dockerfile, Compose file, devcontainer.json, version files, lockfiles, package scripts, .env.example and README. When there is a recipe already, repair it.

An example with all parts. Leave out what the project does not need:

system: [postgresql]
tools: { node: 24, bun: 1.5.0, python: '3.10' }
install:
  run: bun install --frozen-lockfile
  when-changed: [bun.lock, '**/package.json']
services:
  database:
    run: exec su postgres -c 'exec /usr/lib/postgresql/17/bin/postgres -D /var/lib/postgresql/17/main -c config_file=/etc/postgresql/17/main/postgresql.conf'
    ready: pg_isready -h localhost
prepare:
  run: bun run db:migrate && bun run db:seed
  when-changed: ['migrations/**']
servers:
  web: { run: bun run dev, port: 3000 }
secrets: [STRIPE_TEST_KEY]
check: bun run test

What the parts mean, in the order in which they run:
- The sandbox is Debian 13 with git, curl and Python. You are root, and there is no systemd and no Docker.
- system: packages of Debian. tools: names and exact versions of mise. Put a version with a point in quotes when it looks like a number.
- install: the dependencies. It runs again when a file of when-changed changes.
- services: programs that the project needs, such as a database. "run" stays in the foreground, and "ready" ends with 0 when others can use it.
- prepare: makes the tables and the test data. It runs again on top of its old data, so a second run must work and must not make double rows.
- servers: programs of the project itself. They start last. "port" is where they listen.
- secrets: only the names of variables that hold a real secret, such as the key of a paid service. The developer gives the values later. services, prepare, servers and check get them, and system, tools and install do not.
- check: the test, type check or build that shows best that the project works. Never a command that always passes.

Rules:
- Each command runs in bash in the folder of the project. A step with more lines needs "set -e", or a failure in the middle does not count.
- The variables of one command are not there in the next one. Set a variable in the command that needs it.
- Use only test data and made-up values. Never write a secret of the developer into the recipe. The password of a database that the recipe makes itself is made up, so it is no secret. prove_recipe runs without the values. When a part cannot run without one, leave that part out, prove the rest, and say so.
- When a test fails also without the sandbox as its cause, such as one that needs Docker, use a smaller check and say so.
- When prove_recipe fails, read its output, repair the recipe and prove it again. Stop after a few tries without progress, and say what is missing.

At the end, say in a few lines what the recipe does, what it leaves out and what the developer must know.`;

/** Writes the first `.udon/config.yaml` of a project. One that is there already stays. */
export async function createProjectFile(home: string, project: string): Promise<void> {
  const place = await findJobsFile(project);
  if (await Bun.file(place).exists()) {
    return;
  }
  await Bun.write(place, NEW_PROJECT_CONFIG);
  using record = await openRecord(home);
  // The developer said yes to this text, so the next change shows only what is new.
  record.trustJobs(project, NEW_PROJECT_CONFIG);
}
