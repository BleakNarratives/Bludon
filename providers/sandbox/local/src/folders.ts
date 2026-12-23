import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { CommandRequest, Sandbox, SandboxProvider } from '@udon/provider-api';
import { z } from 'zod';

import { findRunning, isGroupAlive, parseIdentity } from './processes.ts';
import { localRunner, stopGroup } from './runner.ts';

/** The variables that a shell needs. The others of the developer can hold secrets. */
const SHELL_VARIABLES = ['HOME', 'LANG', 'PATH', 'SHELL', 'TMPDIR', 'USER'];

/**
 * Each sandbox is a folder in `home`. It keeps the files of the developer apart, but it is no
 * protection: a command can still reach everything that the developer can.
 */
export function createFolderSandboxes(home: string): SandboxProvider {
  return {
    create: async () => {
      const sandbox = openSandbox(home, Bun.randomUUIDv7());
      await mkdir(sandbox.folder, { recursive: true });
      return sandbox;
    },
    name: 'local:folder',
    reopen: async (id) => {
      // An id is a part of a path that "destroy" deletes, so it must be one of ours.
      if (!z.uuidv7().safeParse(id).success) {
        return;
      }
      const sandbox = openSandbox(home, id);
      return (await isThere(sandbox.folder)) ? sandbox : undefined;
    },
  };
}

function openSandbox(home: string, id: string): Sandbox {
  const root = path.resolve(home, id);
  const folder = path.join(root, 'files');
  const handles = path.join(root, 'commands');
  return {
    destroy: async () => {
      await stopAll(handles);
      await rm(root, { force: true, recursive: true });
    },
    findRunning: localRunner.findRunning,
    folder,
    id,
    isOnSharedMachine: true,
    readFile: async (name) => unlessMissing(readFile(path.resolve(folder, name))),
    run: async (request) => runInSandbox(handles, request),
    stop: localRunner.stop,
    suspend: async () => {
      // A folder uses nothing while nobody works in it.
    },
    writeFile: async (name, content) => {
      const file = path.resolve(folder, name);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, content);
    },
  };
}

function shellVariables(): Record<string, string | undefined> {
  return Object.fromEntries(SHELL_VARIABLES.map((name) => [name, Bun.env[name]]));
}

/** "destroy" must also find what an ended command left in the background. */
async function runInSandbox(handles: string, request: CommandRequest): Promise<number> {
  const file = path.join(handles, Bun.randomUUIDv7());
  let group: number | undefined;
  try {
    return await localRunner.run({
      ...request,
      env: { ...shellVariables(), ...request.env },
      onReady: async (handle) => {
        await mkdir(handles, { recursive: true });
        await writeFile(file, handle);
        group = parseIdentity(handle).pid;
        await request.onReady(handle);
      },
    });
  } finally {
    if (group !== undefined && !isGroupAlive(group)) {
      await rm(file, { force: true });
    }
  }
}

async function stopAll(handles: string): Promise<void> {
  const names = (await unlessMissing(readdir(handles))) ?? [];
  const saved = await Promise.all(
    names.map(async (name) => readFile(path.join(handles, name), 'utf8')),
  );
  const running = await findRunning(saved.map((handle) => parseIdentity(handle)));
  await Promise.all(running.map(async ({ pid }) => stopGroup(pid)));
}

async function isThere(folder: string): Promise<boolean> {
  return (await unlessMissing(stat(folder))) !== undefined;
}

async function unlessMissing<T>(result: Promise<T>): Promise<T | undefined> {
  try {
    return await result;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return undefined;
    }
    throw error;
  }
}
