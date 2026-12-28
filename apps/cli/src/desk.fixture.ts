import { chmod, mkdtemp, realpath } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';

import { decodeEvent } from '@udon/events';
import type { UdonEvent } from '@udon/events';
import type { FakeStep } from '@udon/model-fake';

import { openTerminal } from './terminal.fixture.ts';
import type { UdonScreen } from './terminal.fixture.ts';

const NOTICES = 'notices.txt';

type UdonProcess = Bun.Subprocess<Blob | 'ignore', 'pipe', 'pipe'>;

export interface Finished {
  readonly exitCode: number;
  readonly events: readonly UdonEvent[];
  readonly problem: string;
  /** All that the model said. */
  readonly text: string;
}

export interface Told {
  readonly exitCode: number;
  /** All that the terminal shows. */
  readonly shown: string;
}

/** A repository and a home folder of their own, and the real `udon` command. */
export interface Desk {
  readonly repo: string;
  /** The folder with the record of Udon. */
  readonly home: string;
  readonly file: (name: string) => Bun.BunFile;
  /** What Udon sent to the programs that show a message of the computer. */
  readonly readNotices: () => Promise<string>;
  /** Opens the screen of Udon in a terminal. */
  readonly open: (
    answers: readonly FakeStep[],
    args?: readonly string[],
    env?: Record<string, string | undefined>,
  ) => Promise<UdonScreen>;
  /** Starts Udon with the answers that the model gives in this run. */
  readonly start: (
    args: readonly string[],
    answers: readonly FakeStep[],
    place?: string,
  ) => Promise<UdonProcess>;
  /** Runs Udon as a person does, and gives what the terminal shows. */
  readonly show: (args: readonly string[], answers: readonly FakeStep[]) => Promise<string>;
  /** Runs a command that asks for lines, and answers with these. */
  readonly tell: (
    args: readonly string[],
    input: string,
    answers?: readonly FakeStep[],
  ) => Promise<Told>;
  /** `place` is another folder than the repository. */
  readonly run: (
    args: readonly string[],
    answers: readonly FakeStep[],
    place?: string,
  ) => Promise<Finished>;
  /** The same, without UDON_MODEL. */
  readonly runWithoutModel: (
    args: readonly string[],
    answers: readonly FakeStep[],
  ) => Promise<Finished>;
}

interface Launch {
  readonly env?: Record<string, string | undefined>;
  readonly input?: Blob | 'ignore';
  readonly place?: string;
}

/** Udon keeps its record in `udonHome`, or else next to the project. `programs` replaces PATH. */
export async function createDesk(udonHome?: string, programs?: string): Promise<Desk> {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 't-')));
  const repo = path.join(root, 'repo');
  const home = udonHome ?? path.join(root, 'home');
  await Bun.write(path.join(repo, 'README.md'), '# A project\n');
  const command = Bun.fileURLToPath(new URL('main.ts', import.meta.url));
  const quiet = await createQuietPrograms(root);
  let runs = 0;

  const createEnv = async (
    answers: readonly FakeStep[],
  ): Promise<Record<string, string | undefined>> => {
    runs += 1;
    const script = path.join(root, `answers-${runs}.json`);
    await Bun.write(script, JSON.stringify(answers));
    return {
      HOME: root,
      PATH: `${quiet}:${programs ?? Bun.env['PATH'] ?? ''}`,
      TMPDIR: root,
      UDON_FAKE_SCRIPT: script,
      UDON_HOME: home,
      UDON_MODEL: 'fake/scripted',
      // Most tests are about the session. Those of the first start use `udon init`.
      UDON_SETUP: 'off',
      UDON_TEST_SECRET: 'of the developer',
      // Podman keeps its containers there, and the test looks for them too.
      XDG_DATA_HOME: Bun.env['XDG_DATA_HOME'] ?? path.join(homedir(), '.local/share'),
    };
  };
  const launch = async (
    args: readonly string[],
    answers: readonly FakeStep[],
    { env = {}, input = 'ignore', place = repo }: Launch = {},
  ): Promise<UdonProcess> =>
    Bun.spawn([process.execPath, command, ...args], {
      cwd: place,
      env: { ...(await createEnv(answers)), ...env },
      stderr: 'pipe',
      stdin: input,
      stdout: 'pipe',
      windowsHide: true,
    });
  const start: Desk['start'] = async (args, answers, place = repo) =>
    launch([...args, '--json'], answers, { place });
  return {
    file: (name) => Bun.file(path.join(repo, name)),
    home,
    open: async (answers, args = [], env = {}) =>
      openTerminal([process.execPath, command, ...args], {
        cwd: repo,
        env: { ...(await createEnv(answers)), ...env },
      }),
    readNotices: async () => {
      const file = Bun.file(path.join(root, NOTICES));
      return (await file.exists()) ? file.text() : '';
    },
    repo,
    run: async (args, answers, place = repo) => finish(await start(args, answers, place)),
    runWithoutModel: async (args, answers) =>
      finish(await launch([...args, '--json'], answers, { env: { UDON_MODEL: undefined } })),
    show: async (args, answers) => {
      const udon = await launch(args, answers);
      return udon.stdout.text();
    },
    start,
    tell: async (args, input, answers = []) => {
      const udon = await launch(args, answers, { input: new Blob([input]) });
      const [output, problem, exitCode] = await Promise.all([
        udon.stdout.text(),
        udon.stderr.text(),
        udon.exited,
      ]);
      return { exitCode, shown: output + problem };
    },
  };
}

/**
 * The desktop of the developer must not show a message for each test. So these programs stand before
 * those of the system, and write down what they get.
 */
async function createQuietPrograms(root: string): Promise<string> {
  const folder = path.join(root, 'quiet');
  for (const name of ['notify-send', 'osascript']) {
    const file = path.join(folder, name);
    await Bun.write(file, `#!/bin/sh\nprintf '%s\\n' "$@" >> "$HOME/${NOTICES}"\n`);
    await chmod(file, 0o755);
  }
  return folder;
}

export async function finish(udon: UdonProcess): Promise<Finished> {
  const [output, problem, exitCode] = await Promise.all([
    udon.stdout.text(),
    udon.stderr.text(),
    udon.exited,
  ]);
  const events = output
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => decodeEvent(line));
  const text = events
    .filter((event) => event.type === 'text')
    .map((event) => event.delta)
    .join('');
  return { events, exitCode, problem, text };
}

/** Waits until the agent has made a file, so a test knows that its command runs. */
export async function waitForFile(file: Bun.BunFile, seconds = 25): Promise<void> {
  const deadline = performance.now() + seconds * 1000;
  while (!(await file.exists())) {
    if (performance.now() > deadline) {
      throw new Error(`${file.name} did not appear in ${seconds} seconds.`);
    }
    await Bun.sleep(20);
  }
}

/** The process that wrote its id into the file `pid`. */
export async function readProcess(desk: Desk): Promise<number> {
  return Number(await desk.file('pid').text());
}

/** Waits until the process of the session has gone. */
export async function waitForEnd(desk: Desk): Promise<string> {
  return waitUntilGone(await readProcess(desk));
}

export async function waitUntilGone(id: number): Promise<string> {
  const deadline = performance.now() + 20_000;
  while (performance.now() < deadline) {
    try {
      process.kill(id, 0);
    } catch {
      return 'gone';
    }
    await Bun.sleep(20);
  }
  return `process ${id} still runs`;
}
