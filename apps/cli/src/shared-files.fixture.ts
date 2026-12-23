import { afterAll } from 'bun:test';
import { mkdir, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { createLocalSandboxes } from '@udon/sandbox-local';
import { openSharedFiles } from '@udon/workspace';
import type { Question, SharedFiles } from '@udon/workspace';

const root = path.join(tmpdir(), `udon-sync-${Bun.randomUUIDv7()}`);
const provider = createLocalSandboxes(path.join(root, 'sandboxes'));
const LOOK_MS = 50;
const WAIT_MS = 15_000;
const LINES = Array.from({ length: 40 }, (...[, index]) => `line ${index + 1}`);

afterAll(async () => {
  await rm(root, { force: true, recursive: true });
});

export interface Desk extends AsyncDisposable {
  readonly mine: string;
  readonly theirs: string;
  readonly sync: SharedFiles;
  /** Closes the sync and opens it again, as a new start of Udon does. */
  readonly restart: (between?: () => Promise<void>) => Promise<void>;
}

type Files = Readonly<Record<string, string>>;

export async function open(files: Files, prepare?: (mine: string) => Promise<void>): Promise<Desk> {
  const home = path.join(root, Bun.randomUUIDv7());
  const mine = path.join(home, 'mine');
  await mkdir(mine, { recursive: true });
  await write(mine, files);
  await prepare?.(mine);
  const sandbox = await provider.create();
  const start = async (): Promise<SharedFiles> =>
    openSharedFiles({
      folder: mine,
      onError: (error) => {
        throw error;
      },
      sandbox,
      state: path.join(home, 'state'),
    });
  const current = { sync: await start() };
  return {
    mine,
    restart: async (between) => {
      await current.sync[Symbol.asyncDispose]();
      await between?.();
      Object.assign(current, { sync: await start() });
    },
    get sync() {
      return current.sync;
    },
    [Symbol.asyncDispose]: async () => {
      await current.sync[Symbol.asyncDispose]();
      await sandbox.destroy();
    },
    theirs: sandbox.folder,
  };
}

export async function write(folder: string, files: Files): Promise<void> {
  await Promise.all(
    Object.entries(files).map(async ([name, text]) => Bun.write(path.join(folder, name), text)),
  );
}

export async function read(folder: string): Promise<Files> {
  const names = await readdir(folder, { recursive: true, withFileTypes: true });
  const files = names
    .filter((one) => one.isFile())
    .map((one) => path.relative(folder, path.join(one.parentPath, one.name)))
    .filter((name) => !name.startsWith('.git/'))
    .toSorted();
  const texts = await Promise.all(
    files.map(async (name) => Bun.file(path.join(folder, name)).text()),
  );
  return Object.fromEntries(files.map((name, index) => [name, texts[index] ?? '']));
}

export function lines(changes: Readonly<Record<number, string>> = {}): string {
  return `${LINES.map((line, index) => changes[index + 1] ?? line).join('\n')}\n`;
}

export async function run(desk: Desk, command: string): Promise<string> {
  let output = '';
  await desk.sync.runner.run({
    command,
    cwd: desk.theirs,
    env: {},
    onOutput: (chunk) => {
      output += chunk.toString();
    },
    onReady: () => {
      // No test needs the handle.
    },
  });
  return output;
}

export async function git(folder: string, ...args: readonly string[]): Promise<void> {
  const child = Bun.spawn(['git', '-c', 'user.name=a', '-c', 'user.email=a@a', ...args], {
    cwd: folder,
    stderr: 'ignore',
    stdout: 'ignore',
    windowsHide: true,
  });
  await child.exited;
}

export function toText(bytes: Uint8Array | null): string | null {
  return bytes === null ? null : Buffer.from(bytes).toString();
}

export function getQuestion({ sync }: Desk): Question {
  const [question] = sync.questions();
  if (question === undefined) {
    throw new Error('There is no question.');
  }
  return question;
}

/** Waits until a file has this text. */
export async function waitForText(folder: string, name: string, text: string): Promise<boolean> {
  const end = Date.now() + WAIT_MS;
  while (Date.now() < end) {
    const file = Bun.file(path.join(folder, name));
    if ((await file.exists()) && (await file.text()) === text) {
      return true;
    }
    await Bun.sleep(LOOK_MS);
  }
  return false;
}
