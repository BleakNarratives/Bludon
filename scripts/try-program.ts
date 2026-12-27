/**
 * Tries a compiled Udon as a new user has it, with nothing of Udon on the computer.
 * The fake model answers. A release does this on each system before it packs the program.
 * `bun run release:try` tries dist/udon.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { z } from 'zod';

const MANIFEST = new URL('../apps/cli/package.json', import.meta.url);

const WAIT_MS = 60_000;
const POLL_MS = 50;
const SIZE = { cols: 130, rows: 40 } as const;
const ANSWERS = [
  { args: { command: 'echo noodles > soup.txt' }, tool: 'bash' },
  { text: 'The soup is ready.' },
];

interface Place {
  readonly cwd: string;
  readonly env: Record<string, string | undefined>;
}

function check(isRight: boolean, what: string, shown: string): void {
  if (!isRight) {
    throw new Error(`Failed: ${what}. Udon showed:\n${shown}`);
  }
  process.stdout.write(`ok: ${what}\n`);
}

async function show(
  command: readonly string[],
  place: Place,
): Promise<{ readonly exitCode: number; readonly shown: string }> {
  const udon = Bun.spawn([...command], {
    ...place,
    stderr: 'pipe',
    stdin: 'ignore',
    stdout: 'pipe',
    timeout: WAIT_MS,
    windowsHide: true,
  });
  const [output, problem, exitCode] = await Promise.all([
    udon.stdout.text(),
    udon.stderr.text(),
    udon.exited,
  ]);
  return { exitCode, shown: output + problem };
}

/** The start screen draws with a native library, which `--version` never loads. */
async function readStartScreen(program: string, place: Place, version: string): Promise<string> {
  const decoder = new TextDecoder();
  let output = '';
  const udon = Bun.spawn([program], {
    ...place,
    env: { ...place.env, COLORTERM: 'truecolor', TERM: 'xterm-256color' },
    terminal: {
      ...SIZE,
      data: (...[, data]) => {
        output += decoder.decode(data, { stream: true });
      },
    },
    windowsHide: true,
  });
  const deadline = performance.now() + WAIT_MS;
  while (!output.includes(version) && performance.now() < deadline) {
    await Bun.sleep(POLL_MS);
  }
  udon.kill();
  await udon.exited;
  return Bun.stripANSI(output);
}

async function tryIn(program: string, root: string): Promise<void> {
  const folder = path.join(root, 'project');
  const answers = path.join(root, 'answers.json');
  // A project must not run code in Udon itself. Bun reads this file when the build does not forbid it.
  await Bun.write(path.join(folder, 'bunfig.toml'), 'preload = ["./preload.ts"]\n');
  await Bun.write(path.join(folder, 'preload.ts'), 'process.stdout.write("preloaded");\n');
  await Bun.write(answers, JSON.stringify(ANSWERS));
  const env = {
    HOME: root,
    PATH: Bun.env['PATH'],
    TMPDIR: root,
    UDON_FAKE_SCRIPT: answers,
    UDON_HOME: path.join(root, 'home'),
    UDON_MODEL: 'fake/scripted',
    UDON_SETUP: 'off',
  };
  const place = { cwd: folder, env };

  const { version } = z.object({ version: z.string() }).parse(await Bun.file(MANIFEST).json());
  const named = await show([program, '--version'], place);
  check(named.shown.trim() === version, 'it names its version', named.shown);

  // Udon installs browsers and plugins this way. A build with "--aot" cannot do it.
  const asBun = { cwd: root, env: { ...env, BUN_BE_BUN: '1' } };
  const bun = await show([program, '--eval', 'process.stdout.write("noodles")'], asBun);
  check(bun.shown === 'noodles', 'it works as Bun', bun.shown);

  const work = await show([program, 'run', 'cook'], place);
  const soup = Bun.file(path.join(folder, 'soup.txt'));
  check(work.exitCode === 0 && (await soup.exists()), 'the agent runs a command', work.shown);
  check(!work.shown.includes('preloaded'), 'it runs no code of the project', work.shown);
  check(work.shown.includes('The soup is ready.'), 'the agent answers', work.shown);

  const screen = await readStartScreen(program, place, version);
  check(screen.includes(version), 'the start screen shows the version', screen);
}

export async function tryProgram(program: string): Promise<void> {
  // A short name, because the path of a socket must be short.
  const root = await mkdtemp(path.join(tmpdir(), 'u-'));
  try {
    await tryIn(path.resolve(program), root);
  } finally {
    await rm(root, { force: true, recursive: true });
  }
}
