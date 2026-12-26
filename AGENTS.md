# Rules for agents in this repository

Read `SPEC.md` first. It holds the design and the decisions of the user.

## Use what exists

Do not write what a package already does. Look in this order, every time:

1. A Bun built-in, then a `node:` module.
2. An npm package. Read its source, license and age first, and pin the exact version.
3. Our own code, only when neither fits. Say why in the pull request.

Bun does everything it can do: packages, workspaces, type check, lint, format, tests and the executable.

## Commands

| Job                      | Command                |
| ------------------------ | ---------------------- |
| Check everything         | `bun run verify`       |
| Check what changed       | `bun run verify:quick` |
| Fix lint and format      | `bun run fix`          |
| Run Udon from the source | `bun run udon`         |
| Build the executable     | `bun run build`        |

The git hooks run the checks, so do not run all of them yourself before a commit:

- A commit runs `bun run verify:quick`: format, lint, types, and with `bun test --changed` the test files that the commit changes.
- Most tests start `udon` as a program of its own, so Bun does not see which code they test. Run the tests of what you change yourself before a commit.
- A push always runs `bun run verify`.

While you work, run only the tests of what you change.

## Code

- Every lint rule is an error. `bunfig.toml` lists the few that are off, each with its reason. Do not turn off a rule to make code pass.
- Dependencies point down only. `SPEC.md` has the layers under "Folder structure", and the linter checks them.
- Each package has one public file, `src/index.ts`.

## Tests

- Write a test only where it is needed.
- Test behaviour, never code. A test fails only when behaviour changes. If a refactoring breaks a test, the test is wrong.
- A test lives next to the thing that it tests.
- A test that starts containers is in a file `*.container.test.ts`. Only two of them run at the same time, because all containers of the computer share one machine.
- Test through a public entry: the `udon` command, or the public file of a package.
- Spies, stubs and mocks are forbidden. Use real processes, real files and a real database.
- The one exception is the model. Use the `fake` model provider, so that a test needs no login and no money.
