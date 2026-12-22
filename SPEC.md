# Udon

Udon is a coding-agent harness that one config file controls.
The developer describes the work. The main agent delegates it to specialist agents.
Advisors watch the work all the time. The developer approves at decision points.

Status: step 0 of the build order is complete. The rest is design. Small trials ran for the file layer ("Where the files live") and for Pi ("Test first").

## Decided by the user

- Udon is generic. No project-specific agent, rule or workflow goes into it.
- License: MIT. Our own team uses it first. Then we release it to everyone.
- Udon is provider independent. Each user picks a subscription or an API key.
- Foundation: Pi, used as a framework. OpenCode is rejected.
- The TUI has its own custom look, named "Broth". "The TUI" below describes it.
- The harness runs on the developer's computer by default. The developer can choose another environment for a session.
- A session is durable: it continues after a crash, a restart or a closed laptop.
- The developer sees the agents' changes live in their own editor, and can edit at the same time.
- The file layer must carry multiplayer later without a rewrite.
- Delta is only a reference for file sync. We look at it when we are not sure how to do something. A faster way of our own is welcome.
- Udon is built with Udon as soon as it can do a small job.
- Each model level has a fallback model for when a limit is reached or a provider is down.
- Udon does not own agent permissions or project secrets. The project and its sandbox own them.
- Udon notifies the developer when it waits for an approval or finishes.
- Several jobs can run at the same time.
- Quick mode: a small question or fix does not enter a workflow.
- Udon reads the `AGENTS.md` and the skills that a project already has.
- Work runs in an ephemeral sandbox. The first command that needs it creates it. The end of the session deletes it.
- Every external connection is provider independent, not only the models: sandbox, search, code host, security audit, memory storage, company tools.
  Sail, Exa and GitHub are providers, not parts of the core.
- No `core` package. Each part of the engine is its own package.
- Bun does everything: runtime, packages, workspaces, type check, lint, format, tests and the executable.
- `bun compile` makes the native executable. The user chose it on 2026-12-22, although Bun marks it experimental.
- Use what exists, every time: first a Bun built-in, then a package. Write our own code only when neither fits.
- Tests check behaviour, only where a test is needed. A refactoring must never break a test. Spies, stubs and mocks are forbidden. The fake model is the one exception.
- A test lives next to the thing that it tests.
- A setup wizard runs on the first use in a project and creates the config file there.
- The main agent judges how hard a job is and gives simple jobs to cheaper models.
- Users define agent types. The main agent gives each job to the right type.
- Masters run fleets of subagents and report to the main agent.
- Advisors are many background subagents. The user gives each one a mandate. They watch continuously.
- The advisors stay: they watch during the whole job. Code review is also a stage of the process, near the end.
- All review results go to the main agent. It applies the ones that it is sure about.
- Udon audits the security of the system that it builds, as a part of the code review. The audit is an abstract layer: the tool behind it can change. IronBee is one example, not a requirement.
- Udon supports three kinds of model provider: every subscription that we can support, each OpenAI-compatible API, and each Anthropic-compatible API. The user gives an address and a key for the last two.
  Pi has both API kinds and most subscriptions already, so Udon exposes them and writes no client of its own.
- Claude subscription support stays, through `pi-claude-bridge`, as a separate plugin.
  Read on 2026-12-22: Anthropic does not allow a third-party product to offer Claude subscription login without its approval.
  A user may sign in to the unmodified Claude Code. The terms do not say if that covers a product that runs Claude Code. Check this again before the public release.
- LSP support is required.
- Company tools (MCP) connect on demand and do not fill the context.
- Exa is the first search provider.
- A narrator tells the developer, at a high level and without code, what happens now.
  It lists what the agents decided on their own. Example: "Added Temporal for background jobs", "Added these sub-features".
  Deviations from the approved scope are in the same list.
- A check that already passed in the sandbox does not run again on the pull request.
- In a project that uses Udon, a check runs only for what the change affects.
- When the base branch moves after a check passed, Udon updates the branch and runs the affected checks again in the sandbox.
  This is the default. The config can accept the old proof instead.
- All of this is configurable from one config file.
- This TUI is the first step of the larger Udon in `~/Projects/udon-old`. It does not replace that plan.
  Web and multiplayer come later, on top of the same engine.
- A mobile app comes later. The developer continues the same session from the phone, in sync with the computer.
- The engine is separate from the screen, so those surfaces can come later.

### The TUI

The user chose this on 2026-12-22, from drafts that ran in the terminal.

- There is one screen: the session. It works like the chat of Claude Code. `udon` always starts a new session.
- A new session shows the logo at the top, next to the version, the model and the folder. It does not list work that waits.
- A slash command controls everything, for example `/theme`, `/model`, `/changes` or `/sessions`. Its panel opens on the right, and Esc closes it. There are no other shortcuts to learn.
- The chat shows the messages, and one line for each thing that Udon did, with the names of the files. A failure opens its details by itself.
- The developer can write while Udon works. Udon reads the message after the step that runs now.
  Esc stops the running step. When a message waits, Udon reads it at once and goes on with it. When none waits, all work stops. So a second Esc always stops everything.
  Ctrl+C stops all work and puts a waiting message back into the box. When nothing runs, it leaves.
- Udon also answers such a message at once, and the work does not stop. The answer is one to three sentences under the message.
  The message and the answer stand in one card with a bar and a colour of its own. The card waits below the running step and never cuts a text in two. When the agent reads the message, the card takes its place in the chat.
  A small model writes it from the task, the last steps and the step that runs now. It has no tools.
  The working agent still gets the message, with a note that holds the answer, so it does not say the same again. When the agent reads the message first, it answers itself and the small model stops.
  The Claude Code desktop app has the same behaviour since December 2026. We watched it from outside and wrote our own code.
- A small agent, the next-prompt agent, reads the last message of each turn and writes the most logical next message of the developer.
  The empty message box shows it in a faint colour. Tab or the right arrow puts it into the box, so the developer can change it or send it. Any other key ignores it. It never sends anything by itself.
  It uses the cheapest small model of the same provider and the same maker, for example Haiku for a Claude session. Without one, it uses the model of the session.
- Under the message box: the model, the branch, the context, and the limits of the subscription. Each limit fills its own label.

The look:

- The background is one soft light. Its colour shows the state: amber while Udon works, red when it waits for an answer, green when nothing waits.
- The edge of the message box is a light too. It runs around the box while Udon works.
- The logo is a bowl of noodles with a face. Its eyes follow the mouse, and the cursor while the developer types. It chews while it works, cries after a failure, laughs after a success and sleeps when nobody is there.
  When the chat scrolls the bowl away, a small face stays above the message box.
- Three effects: grain, vignette and bloom. Each one has a switch and an amount in `/theme`, and starts at 70%.
  The grain is a picture under the text and needs the Kitty graphics protocol. The other two need 24-bit colour.
  Udon asks the terminal what it supports. An effect that is not supported does not appear, and a coloured bar on the left shows the state.
- Well-known themes, such as Kanagawa and Rosé Pine, in a list with search. The screen shows each one at once.
  The themes come from `tinted-theming/schemes` (MIT). Text that is hard to read gets more contrast.
- A new panel follows the same look.
- A terminal can change the colour of text, as Rex does with "Force theme colors". So a colour with a meaning is a background, or a word says the same.

### Also in the first version

These come from the old plan. The user approved them on 2026-12-22.

- Memory: Udon remembers across sessions. The proposed shape is below.
- Rules: each rule informs, warns or blocks. The developer can waive a rule once, with a reason. Udon records the waiver.
- Budget: each agent has a spending limit, and Udon tracks its tokens.
- Evidence: QA shows a test and a screenshot, log or recording for each requirement.
- Outputs: Udon copies reports, screenshots and other outputs out of the sandbox before it deletes the sandbox.
- Watchdog: an advisor that catches agents in a loop and agents that edit the same file.
- Token saving: a long tool output stays whole in a file. The model gets a summary and the path.

## Proposed, not confirmed by the user

- Use the Pi SDK as the engine. Do not use Pi's ready-made screen. OpenTUI draws our own (the user approved it on 2026-12-22).
  Cost: we also build login, model selection, session resume and diff screens.
- Use a small monorepo with Bun workspaces. "Folder structure" below shows it.
- Start agents directly through the Pi SDK. Do not use ready-made subagent or advisor packages: they bring their own delegation logic.
- We write the workflow engine, the state on disk, the decision list, the setup wizard and the sandbox providers.
- The workflow engine owns the stage order and the approvals, not an agent. State on disk lets a run resume.
- Roles point to model levels (`simple`, `normal`, `hard`). Each user maps the levels to their own accounts.
- Sandbox contract in `provider-api`: create, run a command with streamed output, read and write files, destroy.
  Each provider lists its extra capabilities, such as a port URL or a snapshot. The engine never names a provider.
  The first version ships two providers: Sail and the local machine. The second one proves that the contract is not shaped around Sail.
  The local machine gives no isolation. The wizard says so.
- Setup wizard: `udon` starts it when the project has no config. `udon init` starts it again.
  1. Detect: language, package manager, test and lint commands, language servers, MCP servers, existing logins. Confirm instead of asking.
  2. Models: connect a subscription or an API key, then map `simple`, `normal` and `hard`.
  3. Sandbox: pick a provider and test the connection.
  4. Workflow: pick a template (small fix, feature, full product flow) or start empty.
  5. Advisors and approvals: pick from ready mandates or write one.
  6. Preview the config, write it, then run a short check of each connection.
     Every step has a default, so Enter alone gives a working setup.
     A second run changes only the chosen part and shows the diff. It never overwrites manual edits silently.
     A flag form (`udon init --yes`) works without questions.
- The project config goes to git: agents, workflow, rules, advisors. A small personal file on the computer holds the model map and the sandbox choice.
  The personal file overrides the project config. Keys stay in the system keychain or environment variables, never in either file.
  When a teammate opens a project that has a config, the wizard asks only for the personal part.
- A config from an unknown repository needs approval on first use, because a config can run commands.
- Decision list: the agents must record decisions. The narrator also compares the real changes with the approved scope.
- Ask first: new service, database, paid tool, out-of-scope work. Do and list: sub-feature, behaviour, small package.
- An out-of-scope part stops and asks. The other parts continue.
- Memory, first version:
  - Two scopes: project memory in the repository, shared with the team through git, and personal memory on the developer's computer.
  - Plain Markdown files. No database and no vector search.
  - It holds decisions with their reasons, answers to the decision list ("keep", "undo"), corrections and project facts. It does not hold the chat history.
  - Subagents propose a memory. Only the main agent writes it. The decision list shows each new memory, and the developer can undo it.
  - An agent gets a short index and reads a full memory only when it needs it.
  - A secret never goes into memory. Text from the web or a tool never becomes a memory without the developer's approval.
  - A rule is an order and a memory is knowledge. When they conflict, the rule wins.
- npm name: `udon` is taken. `udon-cli` was free on 2026-12-22. The command stays `udon`.

## Folder structure

Proposed, not confirmed by the user.

```text
udon/
  apps/
    cli/                      the `udon` command
      src/
        commands/             run, init, resume, doctor
        wizard/               the setup screens
  packages/
    tui/                      the session screen, panels, themes. It reads events and knows no engine
    session/                  opens a session and connects the parts, the only entry for a screen
    workflow/                 stages, approvals, resume
    advisors/                 standing watchers, with the watchdog
    narrator/                 current work and the decision list
    agents/                   main agent, masters, fleets, agent types, budget
    workspace/                the job record, folder sync, branches, merge, undo
    checks/                   picks the checks to run, runs them, records the proof
    memory/                   project and personal memory
    rules/                    inform, warn, block, waivers
    config/                   schema, project and personal files, project detection
    events/                   the event stream that every screen reads
    provider-api/             one contract per provider kind, and its shared contract tests
  providers/
    sandbox/
      local/
      sail/
    session-host/
      local/
    search/
      exa/
    code-host/
      github/
    security/
      local-scanners/
    model/
      claude-subscription/
  templates/                  small fix, feature, full product flow
  docs/
  bunfig.toml                 lint, format and test settings
  package.json                workspaces and scripts
  tsconfig.json
```

- Dependencies point down only. A package never imports one from its own layer or a layer above:
  1. `apps/cli`
  2. `session`
  3. `workflow`, `advisors`, `narrator`
  4. `agents`
  5. `memory`, `rules`, `checks`, `workspace`
  6. `config`, `events`, `provider-api`
- `tui` imports only `events`. `apps/cli` connects it to `session`.
- `providers/<kind>/<name>` is one package. The kind folder holds no code and no `package.json`.
  The workspace pattern is `providers/*/*`. The package name is `@udon/<kind>-<name>`, for example `@udon/sandbox-sail`.
  `provider-api` has one contract file per kind, with the same name as the kind folder.
- Providers import only `provider-api`. No engine package imports a provider or a screen.
- Each package has one public entry file. Other packages never import its inner files.
- Packages export TypeScript source, so no package needs its own build step.
- Do not add a `core`, `shared`, `common` or `utils` package. Put a helper in the package that owns its topic.
- Only `apps/cli` knows which providers exist. It loads the ones that the config names.
- Pi already covers model providers. A model package exists only for what Pi does not have, such as the Claude subscription.
- MCP covers company tools, and the config lists language servers. Neither needs a package per tool.
- Memory starts with Markdown files inside `packages/memory`. The storage moves to `providers/` when a second storage exists.

A project that uses Udon gets:

```text
.udon/
  config.yaml                 agents, workflow, rules, advisors (git)
  memory/                     project memory (git)
  runs/                       state and outputs of each run (git ignores it)
~/.config/udon/
  config.yaml                 personal model map and sandbox choice
  memory/                     personal memory
```

Commands, all present in Bun 1.5.0:

| Job        | Command       |
| ---------- | ------------- |
| Type check | `bun check`   |
| Lint       | `bun lint`    |
| Format     | `bun fmt`     |
| Test       | `bun test`    |
| Executable | `bun compile` |

The executable needs `--aot-allow-code-from-disk`, because providers such as `pi-claude-bridge` load from the disk.
`bun compile` builds only for the system it runs on, so each system needs its own build machine.

## Where a session runs

The user approved this section on 2026-12-22.

Two separate things:

- Durable: Udon saves each finished step, so a stopped session continues from the last one.
- Session environment: the machine where the engine runs. It decides if work goes on while the laptop is closed.

| Environment               | Laptop closed                       | When   |
| ------------------------- | ----------------------------------- | ------ |
| This computer             | Stops, then continues when it wakes | First  |
| A server of the developer | Work goes on                        | Second |

- The engine is a background process. The TUI connects to it through the event stream, also over the network. A closed terminal stops nothing.
- `session-host` is a provider kind, like `sandbox`. The wizard asks for a default, and each new session can change it.
- The session environment is not the sandbox. It holds the logins and lives as long as the session. Agent commands never run in it when a remote sandbox is set.
- A server needs its own model logins. Read each provider's subscription terms before we support a subscription there.
- An interrupted model call runs again. An interrupted command may have changed something, so Udon records start and end.
  When the end is missing, the agent checks the real state first. It does not repeat the command blindly.
- Look at a ready library before we write the step storage. Candidates with SQLite and Bun: Reflow (MIT), Aiki (Apache-2.0, beta).
  DBOS is more mature, but its TypeScript version needs Postgres. That is too heavy for a local tool.

## Where the files live

The user rejected "files only in the sandbox with git checkpoints": it blocks live editing and would not survive multiplayer.
The user approved the five safety rules on 2026-12-22. The rest of the design is proposed, not confirmed by the user.

The truth is a live record of the job, not a folder. Folders are copies of it.

```text
          job record (ordered log, on the session host)
            /              |                  \
   your folder      sandbox checkout     later: a teammate
   your editor      commands, tests      or the web app
```

1. The session host puts all changes in one order and gives each one a number. There is no CRDT.
2. A change names the file, the content that it started from and the new content. Content has the same id that git gives it.
   A file that nobody changed stays a reference to its git blob and costs nothing.
3. If the file still has the content that the change started from, the host accepts the change. Else it merges the two by lines.
   When the same lines changed, it asks. A merge runs only when two sides touched the same file.
4. Udon gives each job its own folder on the computer. The developer opens it in any editor. The normal working folder stays untouched.
5. A small sync process watches each folder. It reads only changed files, and scans file dates every 10 seconds as a backup.
6. Each change keeps its author, conversation step and decision. "Undo" on a decision uses this.
7. Each agent works on its own branch of the record and has its own checkout in the sandbox, so half-finished work of one agent does not break the tests of another.
   A finished step merges into the main line of the job. The developer's folder shows the main line, or follows one agent.
8. Git keeps the commits. Udon makes a commit from the main line at a clean point.

### Safety rules

The user approved these rules on 2026-12-22.

1. Same lines changed on both sides: do not write an automatic merge to disk. Ask the master or the developer.
2. A save that looks like it started from old text: ask, do not guess.
3. Two new files on the same path: keep both. A delete against an edit: ask.
4. Before a command runs, wait until the checkout has the expected change number.
5. On attach or reconnect, record the changes on disk first. Only then write to disk.

Also:

- While a question is open, each side keeps its own text.
- Udon saves the record before it writes any file. After a crash it recognizes its own writes, because the content id is the same.
- Files that git ignores do not sync. Each checkout installs its own dependencies.
- A file that is binary, over 1 MB or not valid UTF-8 syncs as a whole file. When both sides change it, Udon asks.
- Large changes travel in compressed chunks of 400 files, so the connection stays alive.
- A dead connection can look open. Both sides send a small message every 1.5 s and drop the connection after 5 s of silence.
- Live means "on save" with a normal editor.

### Measured

Measured on 2026-12-22 with a throwaway trial and a clone of `microsoft/vscode` (21,743 files, 374 of them binary).
One side ran on the Mac and one in a Linux container on the same Mac, with 25 ms of added delay each way.

| Case                                                                             | Result                                                    |
| -------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Save to the other side, median                                                   | 47 ms to Linux, 37 ms to the Mac                          |
| A formatter over 1,000 files                                                     | 0.2 s                                                     |
| A formatter over 10,000 files                                                    | 2.3 s, 1.3 s of it the formatter's own writes. 41 MB sent |
| A single save after those 10,000 files                                           | As fast as before, 172 bytes                              |
| Rename a folder with 1,355 files while the other side edits one                  | 0.13 s, the edit survived                                 |
| Switch a git branch with 3,000 changed files                                     | 0.5 s after git finished                                  |
| A 9.7 MB binary file                                                             | 0.15 s                                                    |
| A command right after a remote edit, with the wait                               | 20 of 20 correct, 28 ms median                            |
| All five rules, and 40 saves at once in one file                                 | Nothing lost                                              |
| Connection dead for 12 s, 100 rounds of saves, a rename, a new file and a delete | Nothing lost, in sync 3.4 s after it returned             |
| A process killed during a 600-file write, 4 points on each side                  | 8 of 8 recovered, all files equal                         |
| Restart on the Mac after the 10,000 files                                        | Ready in 0.3 s                                            |
| Memory of the sync process                                                       | Up to 143 MB                                              |

### Why not a CRDT

A CRDT merges letter by letter. Rule 1 asks a person in exactly that case, so the letter merge has no use here, and it costs a lot.

- Loro (`loro-crdt` 1.21.2) turned `50` and `77` on one line into `770`, with no error.
- With one Loro document for the repository, 10,000 changed files did not finish in 110 s. Each file made the next one slower.
  One document per file was better in memory: 11.7 s to change and 5 s to import.
- Letter-by-letter editing of one open file by two people needs a CRDT. "Ready for multiplayer" below shows how it fits on top.

Cost of this choice: the session host decides the order, so a side without a connection keeps its changes until it can reach the host.

### Ready for multiplayer

Proposed, not confirmed by the user.

Teammates who work in their own editors need no CRDT: each one is one more side of the record. Only two people who type in the same open file need one.
We do not build that part now. It comes as a layer above the record:

1. When a second person opens a file in a live editor, the session host makes a CRDT document from the file's current content. Only the host does this.
2. The people type in that document. The host writes its text to the record as a normal change after each short pause.
3. An agent's save goes into the live document as an edit from the version that the agent read. When the same lines changed, Udon asks, as rule 1 says.
4. When the last person closes the file, the CRDT document goes away. The record keeps the result.

Tried on 2026-12-22 in memory with Loro: 200 runs, two people who type letter by letter and an agent that saves the same file.
All sides ended equal, and none of the 87,400 letters was lost. 673 agent saves merged and 87 asked. The record did not change for this.
Not tried: a real editor, a network, cursors.

The first version does nothing extra for this. It needs these three things for its own work, and they are enough:

- A change names its author. Undo of a decision needs it.
- Nothing in the code assumes exactly two sides. The developer's folder and several agents are already more than two.
- Every write to a file goes through `workspace`. The safety rules need it.

### Still to find out

- Two physical machines over the internet.
- The log stores full contents: 11,000 changed files took 225 MB. Compress it and drop old content that no undo needs.
- Agent branches of the record, and undo of one decision. The trial has only one line of changes.
- More than two sides at once.
- Symbolic links, a changed file mode, and files that git converts at checkout, such as line endings.
- How the question looks in the TUI.

### Delta as a reference

Delta is a product with a similar file sync. We look at it when we are not sure how to do something. We write our own code and copy none.

- Its blog says that a file's starting text stays a reference to its git blob. This idea fixed our slow trial.
- After a lost connection, two sides exchange a short list of versions with growing gaps, find the last common one and send only what is missing.
- Each checkout is its own git clone, not a git worktree, because git allows a branch in one worktree only.
- On APFS, Btrfs and XFS, a new checkout is a copy-on-write clone, so it is fast and takes little space.
- A script in the repository, `.agents/prepare`, prepares each new checkout. `.agents/linked` names ignored files, such as `.env`, that checkouts share.
  Udon can support the same two files, so a project does not need a second setup.
- Measured with Delta 0.33.0, two folders on one Mac: a stale save removed the other side's edit, and `50` against `77` became `5077`, both without a warning that we saw.
  On the VS Code repository, 6,025 of 10,000 formatted files arrived in 60 s, and one save took 3.7 s. Delta also records more than our trial, so the times do not compare the same work.

Delta's Claude Code plugin is AGPL-3.0, so do not copy code from it into this MIT project.
Sources: https://delta.dev/deltadb, https://delta.dev/blog/fine-grained-version-control-for-agents,
https://delta.dev/blog/escaping-the-tyranny-of-worktrees, https://delta.dev/docs/concepts/worktrees

Open point: `pi-lsp-adapter` starts language servers on its own machine. They can read a synced checkout there. Test it.

## Security audit

The user decided on 2026-12-22 that this layer is abstract, is a part of the code review, and sends its results to the main agent.
The details below are proposed, not confirmed by the user.

It audits the project that Udon works on: its code, dependencies, secrets and configuration. It does not control what an agent may do. The project and its sandbox own that.

- `security` is a provider kind. The contract:
  - In: a checkout at one commit, the changed files, the scope (`changes` or `full`), and the address of the running application when there is one.
  - Out: findings, and the parts that the provider could not check. A finding has a rule, a severity, a file and line, an explanation and evidence.
  - Each provider lists what it covers: code, dependencies, secrets, configuration, running application.
  - Use SARIF as the exchange format. Many scanners write it already.
- A project can use several providers at once. Udon joins equal findings.
- "No findings" and "not checked" are different results. A provider that fails or times out never counts as a pass.
- It runs in the code review stage, on the changed files. A scan of the whole project runs on request.
- The findings go to the main agent with the other review results. There is no separate security gate.
  - Sure that it is right: the main agent has it fixed, and the checks and the scan run again on the change.
  - Sure that it is wrong: the main agent drops it. The decision list shows it with the reason.
  - Not sure: the decision list shows it, and the developer decides.
- Scanners miss logic errors, such as a user who can read another user's data. The code review has a security reviewer for these. It tries to prove each finding in the sandbox.
- A provider says if it sends code to another company. The wizard shows this before the user picks it.

First providers: a local one that runs open-source scanners in the sandbox, so no code leaves it. Candidates: Opengrep or Semgrep for code, OSV-Scanner for dependencies, Gitleaks for secrets.
Check their licenses, and the licenses of their rule sets, before we ship them. A hosted provider comes second and proves that the contract is not shaped around local tools.

IronBee, read on 2026-12-22: mostly a quality product that reviews code and tries the running application. Security is one of its four parts: a scheduled scan of the default branch.
Its public pages do not describe an API or a findings format, so it is not a good first provider for this kind. It can fit the code review stage.
Source: https://ironbee.ai

## Checks and CI

Proposed, not confirmed by the user.

### Do not run a passed check again

1. The work is finished and committed. Udon updates the branch with the base branch.
2. Udon makes a clean checkout of that commit in a fresh sandbox. It runs the checks there itself and reads the exit codes.
   A result that an agent reports is never proof.
3. Udon records the proof: commit, base commit, command, sandbox image, result, log.
4. Udon pushes the commit and reports each check to the code host as a commit status for that commit.
5. CI starts with one small job that reads the proof. A check with a valid proof is skipped. Every other check runs.

- A new commit makes the proof invalid. So does a base branch that moved, unless the config accepts the old proof.
- Skip a job with a job condition, never with a workflow path filter. GitHub counts a skipped job as success.
  A skipped workflow leaves its required checks pending and blocks the merge.
- CI always runs the checks when the pull request comes from a fork, when no proof exists, or when the proof cannot be read.
- A check that needs another system, such as macOS or Windows, always runs in CI. So does a deploy build.
- On GitHub, any person with write access can set a commit status. That is fine for a team that trusts its members.
  A stricter project needs a GitHub App as the only accepted source. That is a later step.
- `gh-signoff` (basecamp, MIT) does the status part for local CI. Read it before we write ours.

### Run only what the change affects

- Udon does not build its own dependency graph. It uses the tool that the project has:
  Turborepo `--affected`, Nx `affected`, `bun test --changed`, or the equal option of another test runner.
- The wizard detects the tool and writes the command into the config. The developer can change it.
- A project without such a tool runs the full check. Udon says so and can suggest a setup. It never guesses which tests to skip.
- During the work, agents run only the affected checks. Before the pull request, Udon runs the affected set once on the final commit.
- Selection can miss a hidden dependency. The config can ask for a full run on the main branch or on a schedule.
- A shared cache, such as Turborepo Remote Cache, already gives both results in a project that has one. Then Udon uses it.
  The agent's sandbox must not hold a key that can write to a cache that trusted builds read.

## Later, from the old plan

Not in the first version. Read `PROJECT.md` and `ROADMAP.md` in `~/Projects/udon-old` before you design one of these.

- A mobile app that continues a session in sync. The phone is one more screen on the event stream: it follows the work, answers questions and approvals, and sends messages.
  With the session on this computer, the phone works only while the computer is awake. A session on a server has no such limit.
  The phone needs a secure way to reach the session host from outside the home network. Design it with the server session.
- Web and desktop apps, multiplayer, accounts, workspaces, projects, on-premises install.
- The company brain: memory fed from Slack, Notion, Linear and similar sources, with search by meaning.
- The same task on two models, side by side.
- A fork of a session from an earlier point.
- A live preview of the dev server.
- A fallback search provider.

The old plan differs in these points. This file wins for the first version:

| Topic             | Old plan                          | This version                                 |
| ----------------- | --------------------------------- | -------------------------------------------- |
| Screen            | Web and Tauri desktop             | TUI                                          |
| Harness           | Own core on the Vercel AI SDK     | Pi                                           |
| History and state | Cloud                             | Local disk                                   |
| Model choice      | AutoRouter that scores models     | The main agent chooses                       |
| Approval          | No diff approval, edits land live | Scope, design and merge approvals (proposed) |

## Draft config

A sketch from the first design. The field names can change.

```yaml
main:
  model: claude/opus
search:
  provider: exa
sandbox:
  provider: sail
  start: first-command
  stop: session-end
agents:
  backend-master:
    model: claude/opus
    fleet: { agent: backend-dev, max: 3 }
  backend-dev:
    model: fireworks/kimi
    tools: [shell, edit, lsp]
advisors:
  security:
    task: "Watch permissions and data access"
    model: copilot/gpt
    every: 5m
narrator:
  model: fireworks/glm-flash
  report: [new-tool, sub-feature, behavior, out-of-scope]
  ask-first: [out-of-scope]
workflow:
  - stage: research
    parallel: [product, competitor, tech]
  - approval: scope
  - stage: backend
    agent: backend-master
    retry: 2
  - approval: merge
```

## Example workflow

This is the user's own workflow. It is one config, not part of the core.

1. A product manager writes the goal, the success measure and the size of the work.
2. Research in parallel: product best practice, competitors, marketing, acquisition, technical.
3. Approval: scope.
4. A design-inspiration fleet decides UI, UX and AX (agent experience).
5. Gherkin scenarios.
6. A designer master and fleet make Elyx files. A UI developer fleet stays aligned with them and builds new components in Storybook first. An API contract is written.
7. Approval: design.
8. A backend master and specialist fleet build inside-out with TDD.
9. A frontend master and fleet build the frontend.
10. In parallel: a test automation master and fleet pass the Gherkin scenarios. A QA master and fleet do monkey testing on browser, desktop and mobile.
11. Code review: a reviewer that did not write the code reads the final diff and tries the application. Each advisor signs off. The product manager checks that the goal is met.
12. Pull request, approval, merge, then a check after the merge.

The approvals, the goal step, the API contract, the advisors' sign-off and the check after the merge are proposals.
Also proposed: a bug goes back to its master, and after two failed rounds to the developer. Small work skips research and design.

## Known facts

Checked in the npm registry on 2026-12-22:

| Package                           | Version | License    |
| --------------------------------- | ------- | ---------- |
| `@earendil-works/pi-coding-agent` | 1.11.0  | MIT        |
| `@opentui/core`                   | 0.9.19  | MIT        |
| `clipboardy`                      | 5.3.2   | MIT        |
| `@xterm/headless` (tests)         | 6.0.0   | MIT        |
| `pi-claude-bridge`                | 0.13.4  | MIT        |
| `pi-lsp-adapter`                  | 0.2.1   | MIT        |
| `pi-mcp-adapter`                  | 7.0.1   | MIT        |
| `@sailresearch/sdk`               | 0.26.0  | Apache-2.0 |

Read in the Pi 1.11.0 docs:

- `createAgentSession()` embeds agents without a screen. Read `docs/sdk.md` in the package.
- Pi has a built-in MCP extension with a `deferred` mode. Try it before `pi-mcp-adapter`.
  SDK sessions do not load it by default: add `createMcpExtension()` and call `session.bindExtensions()`.

## Test first

Still open:

1. Do five agents run at the same time across Claude, Copilot and Fireworks?
2. With the Sail provider, does the VM start on the first command, and is it really deleted at the end?
3. Does the Sail SDK work under Bun, and inside a compiled binary? It declares only Node and loads a native module.
   Fallback: run only that part in a Node process.

Tested on 2026-12-22, on macOS with Bun 1.5.0, Pi 1.11.0, `pi-claude-bridge` 0.13.4 and Claude Haiku 5.5. Each case ran once or twice:

- Pi and the bridge work under Bun with a Claude subscription. One agent ran a failing test, fixed the bug and ran the test again in 5 seconds.
- After a restart, the session continues and the agent knows the earlier talk. Pi is ready in about 0.3 seconds.
- After `kill -9` in the middle of a command, the session continues. The record holds the command that started, without a result.
- **A command that was running stays alive after `kill -9`.** The new process does not know it. The agent said that the command did not finish. The command then wrote its file.
  So Udon records the process group of each command before it waits for it. At the next start, it stops or reattaches what is left before the agent continues.
- A compiled binary (147 MB) can load a plugin that is installed later, from the disk. It ran a command and continued a session.
- The bridge does not work inside the compiled binary, because it reads its own `package.json`. Install it as a separate plugin. It takes about 340 MB, because it brings its own Claude Code. It can also use the Claude Code that the user has.

The live sync test is done. See "Where the files live".

Review the source of each third-party package and pin its version before you install it.

## Open questions

- Do backend and frontend run in sequence or in parallel? Proposal: sequence by default, parallel in the config.
- Is the "ask first" list above right?

## Build order

The user approved this order on 2026-12-22.

0. One agent, the local machine, a plain screen, and a session that continues after a restart. It finishes one small fix from start to end.
   Also a set of 10 to 20 real tasks from our own work, to measure each later step.
1. TUI, live file sync, sandbox, decision list. The checks run in a clean sandbox and show evidence. Still one agent.
2. Workflow, approvals, and the code review stage. The reviewer is not the agent that wrote the code. It reads the diff, runs the application and tries it.
   The security audit starts here, with the local scanners.
3. Main agent and specialists. Each agent has its own area of files. They become the default only when they beat one agent on the task set.
4. Advisors, memory, rules. Start with one or two advisors that each have a narrow mandate.
5. Wizard, CI proof, a session on a server, more providers. Then the mobile app.

Why this order, from a search on 2026-12-22:

- Several agents help on large work that splits into independent parts. On shared files they conflict, and they cost more.
- In a study of 31,073 comments from one AI review tool, developers rejected 56%. So an advisor needs a narrow mandate, and advisors alone are not enough.
- In a case from Anthropic, a separate reviewer worked well when it used the running application.
- Models improve and make some stages useless. The config must be able to drop a stage.

Sources: https://www.anthropic.com/engineering/harness-design-long-running-apps, https://frontier.replit.com/throwing-headcount-at-the-problem/,
https://arxiv.org/abs/2512.08296, https://arxiv.org/abs/2607.03316, https://arxiv.org/abs/2604.03196

After step 0, use Udon to build Udon. The user approved step 0 and the first three points on 2026-12-22:

- A development version runs apart from the version that does the work. `UDON_HOME` moves the background process, the personal files and the run state to another folder.
  The record has a format number. A version that does not know the number refuses to open the record.
- An agent can use Udon without the screen. `udon run --json` prints the event stream, and a command answers an approval. CI and the later mobile app use the same way in.
- A fake model provider gives answers written in advance. Tests of Udon are then free, fast and repeatable, and a sandbox needs no real key.
- Udon has no special mode for its own repository. When we need something special, other projects probably need it too.
- The repository holds its own `.udon/config.yaml`, with the agents and the workflow that we use.
- The last released binary does the work, never the code under change. A broken change then cannot stop the tool that must fix it.
- Udon still works on its own repository when a sandbox, a provider or the live sync is down: the local provider is the fallback.
- Each problem that we meet becomes a job in Udon.

At each step, give the same job to one agent alone and compare time, cost and quality.

## Step 0, state on 2026-12-22

Built: `udon run` and `udon resume`, the event stream (`--json`), the job record with a format number, the local sandbox, the fake model, the Claude subscription, all model providers of Pi, and `UDON_HOME`.

- The bash tool starts each command behind a gate. The record knows the process group before the command starts, so a crash cannot hide a command.
- At the next start, Udon stops the commands that are still running and tells the agent.
- A lock allows one Udon per session. The system frees it when the process dies.
- The folder of a project is `.udon`, never `.pi`. Udon ignores `.pi` in the repository, also its settings: they can name a command that Pi runs at the start.
  Pi's own files live inside the folder of Udon (`~/.config/udon/pi`). Udon never touches `~/.pi`.
- The agent reads `AGENTS.md` and `.agents/skills` of the repository. Both are only text.
- The screen removes control characters from everything that a model or a file wrote.

- `udon login` connects a provider with an account or a key, `udon logout` forgets it, and `udon models` lists what works now.
  `udon connect <name> <url>` adds any API that is compatible with OpenAI or Anthropic, and asks the server for its models.
  The screens for this in the TUI come with step 1 and use the same functions.
- The page that the browser shows after a sign-in is ours. `patches/` changes that one file of Pi, because Pi has no option for it for most providers.
  The patch names one version of Pi. Make it again after each update of Pi, or Pi's page comes back. The look is a first draft: step 1 looks at it again with the TUI.
- Udon does not offer Pi's own login for a Claude subscription, because Anthropic does not allow it. The plugin stays the only way.
- Pi runs a stored key that starts with `!` as a command. Udon stores a key only as text.
- Logins are in `~/.config/udon/pi/auth.json`, which only the user can read. Until the sandbox of step 1 exists, a command of the agent runs as the user and can read it too.

First real job: one past bug from a large private repository, in a copy without its later history. Udon with Claude Opus 5.5 fixed it in 69 seconds.
The tests of the original fix passed on the result. Before the fix, one of them failed.
Later jobs work the same way. The tasks and their code stay out of this repository, because it becomes public.

Not built yet: the background process. A closed terminal still stops the work.

## How we measure Udon

The user approved this on 2026-12-22. A new part, such as planning, parallel agents or review, stays only when it makes the results better for its time.

- **Our own tasks:** 12 past bugs of a private repository, and 6 spare ones. Udon gets the description and a copy without history. The tests of the real fix run after Udon ends.
  They are short, so they check often that nothing broke. They live in a private repository, never in this one.
- **RoadmapBench:** 6 of its 22 TypeScript tasks, chosen before the first run. Each one asks for all features of the next version of an open-source project, so it shows what planning and parallel agents bring.
  It is MIT, has 115 tasks in the Harbor format, and gives a part of the score for a part of the work. It starts after step 1, because it needs Udon in a Linux container.
  Run it only for a large part, and several times, because one run is noisy. Open: how the Claude login gets into the container safely, and a machine with an Intel processor, because the image that we checked has no ARM version.
- **Harness Leaderboard** (Hugging Face): the goal outside. It gives the same open models to each harness, and on 2026-12-22 plain Pi was in the group of rank 7 of 25.
  A harness enters with a pull request that holds a manifest. It needs an open source license and a Linux release with a fixed version. The light run costs about $35 and the contributor pays it.
- Compare only with the same model. A result with another model says nothing about Udon.
- Not used: SWE-bench Verified and Pro. OpenAI stopped using the first (models know the tasks) and found about 30% of the second broken.

### Results

Our own 12 tasks with Claude Opus 5.5, one run each, on 2026-12-22:

| Version                       | Solved | Tool calls | Output tokens |
| ----------------------------- | ------ | ---------- | ------------- |
| First version, plain Pi tools | 11     | 259        | 116,260       |
| With the ideas of Oppi        | 12     | 182        | 73,387        |

Almost all of the difference comes from two tasks. The other ten are equal: 155 and 153 calls. So the new version is not worse, but one run does not prove that it is better.
The times are left out, because other work loaded the computer.

The tasks are nearly all solved now, so they show if something breaks. To show that a new part helps, we need harder tasks, such as RoadmapBench.

## Next step

Step 0 is complete. The user approved this order on 2026-12-22: start step 1 with the TUI, and the sandbox follows.
The TUI also gets the screens for the model providers, and the sign-in page gets a second look.
