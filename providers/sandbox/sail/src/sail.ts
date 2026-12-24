import path from 'node:path';

import type { Sailbox } from '@sailresearch/sdk';
import { isPortTaken } from '@udon/command-runner';
import type { Forward, NewSandbox, Sandbox, SandboxProvider } from '@udon/provider-api';

import { createAccount, deleteKey, hasKey, saveKey } from './account.ts';
import type { Account } from './account.ts';
import { createSailRunner } from './programs.ts';
import { findSaved, saveState } from './saved.ts';

const FOLDER = '/workspace';
/** Sail takes money only for what a machine uses. These are its limits. */
const LIMITS = { memoryLimitGib: 16, vcpuCount: 4 } as const;
/** A machine that Udon forgot, for example after a crash, ends by itself. */
const TEMPORARY = { maxLifetimeSeconds: 3600, terminateAfterIdleSeconds: 600 } as const;
const GONE: ReadonlySet<string> = new Set(['failed', 'terminated', 'terminating']);

/** Each sandbox is a virtual machine at Sail. The key of the account is in `home`. */
export function createSailSandboxes(home: string): SandboxProvider {
  const open = createAccount(home);
  return {
    account: {
      connect: async (key) => saveKey(home, key),
      disconnect: async () => deleteKey(home),
    },
    check: async () => ({ state: (await hasKey(home)) ? 'ready' : 'unconnected' }),
    create: async (wanted = {}) => {
      const account = await open();
      const box = await start(account, wanted);
      const sandbox = openSailbox(account, box);
      try {
        await box.run(['mkdir', '-p', FOLDER], { check: true });
      } catch (error) {
        await Promise.allSettled([sandbox.destroy()]);
        throw error;
      }
      return sandbox;
    },
    isRemote: true,
    name: 'sail',
    reopen: async (id) => {
      if (id === '') {
        return;
      }
      const account = await open();
      const box = await find(account, id);
      if (box?.status === 'paused') {
        await box.resume();
      }
      return box === undefined ? undefined : openSailbox(account, box);
    },
    title: 'Sail',
  };
}

async function start(
  account: Account,
  { from, isTemporary = false }: NewSandbox,
): Promise<Sailbox> {
  const { appId, boxes, client, isGone } = account;
  // The name says nothing about the project.
  const name = `udon-${Bun.randomUUIDv7()}`;
  // Another one can have work that is nowhere else, so only Udon deletes it.
  const life = isTemporary ? TEMPORARY : {};
  const saved = from === undefined ? undefined : await findSaved(account, from);
  if (saved !== undefined) {
    try {
      const { checkpointId } = saved;
      return await boxes.fromCheckpoint({ ...life, checkpointId, client, name });
    } catch (error) {
      if (!isGone(error)) {
        throw error;
      }
      // It ended a moment ago. An empty sandbox only needs longer.
    }
  }
  return boxes.create({
    ...LIMITS,
    ...life,
    app: appId,
    client,
    name,
    visibility: 'private',
  });
}

/** Gives nothing for a machine that is gone, or that Udon did not make. */
async function find(
  { appId, boxes, client, isGone }: Account,
  id: string,
): Promise<Sailbox | undefined> {
  try {
    const box = await boxes.get(id, { client });
    return box.appId === appId && !GONE.has(box.status) ? box : undefined;
  } catch (error) {
    if (isGone(error)) {
      return undefined;
    }
    throw error;
  }
}

function openSailbox(account: Account, box: Sailbox): Sandbox {
  const { isGone, isMissingFile } = account;
  const place = (file: string): string => path.posix.resolve(FOLDER, file);
  return {
    ...createSailRunner(box),
    destroy: async () => {
      try {
        await box.terminate();
      } catch (error) {
        if (!isGone(error)) {
          throw error;
        }
      }
    },
    folder: FOLDER,
    forward: async (port) => forward(box, port),
    id: box.sailboxId,
    isOnSharedMachine: false,
    readFile: async (file) => {
      try {
        return new Uint8Array(await box.fs.read(place(file)));
      } catch (error) {
        if (isMissingFile(error)) {
          return;
        }
        throw error;
      }
    },
    save: async (state, signal) => saveState(account, box, { signal, state }),
    suspend: async () => {
      // Its memory goes to the disk, and the next command wakes it.
      await box.sleep();
    },
    writeFile: async (file, content) => {
      await box.fs.write(place(file), content);
    },
  };
}

/** Nobody else can reach the port, because it is not open at Sail. */
async function forward(box: Sailbox, port: number): Promise<Forward> {
  const own = (await isPortTaken(port)) ? undefined : await tryForward(box, port);
  const opened = own ?? (await box.forwardPort(port));
  return {
    port: opened.localPort,
    [Symbol.asyncDispose]: async () => opened.close(),
  };
}

async function tryForward(
  box: Sailbox,
  port: number,
): Promise<Awaited<ReturnType<Sailbox['forwardPort']>> | undefined> {
  try {
    return await box.forwardPort(port, { localPort: port });
  } catch {
    // Another program was faster, or the port needs more rights.
    return undefined;
  }
}
