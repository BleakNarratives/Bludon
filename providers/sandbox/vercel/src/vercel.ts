import { createCloudSandboxes } from '@udon/cloud-sandbox';
import type { Cloud, CloudMachine } from '@udon/cloud-sandbox';
import type { SandboxProvider } from '@udon/provider-api';
import type { Sandbox } from '@vercel/sandbox';

import { openAccount } from './account.ts';
import type { Account } from './account.ts';
import { startProgram } from './programs.ts';

/** Only machines with this mark belong to Udon. */
const MARK = { app: 'udon' } as const;
/**
 * Vercel does not see that a command runs, so Udon moves this end while one does. After it, a
 * machine sleeps with its files and without its programs. A machine that only this process uses
 * loses its files too, so a crash leaves none.
 */
const AWAKE_MS = 600_000;
/** Only the last copy of the files stays, until the developer deletes the machine. */
const COPIES = { count: 1, deleteEvicted: true, expiration: 0 } as const;
/** Each processor brings 2 GB of memory. */
const SIZE = { vcpus: 2 } as const;
/** Ubuntu of Vercel with git, Python and Node. */
const IMAGE = 'vercel/sandbox/universal:latest';
/** The home of the user who writes the files. */
const UPLOADS = '/vercel';
const PLACE = 'mkdir -p "$(dirname "$2")" && cat "$1" > "$2" && rm "$1"';
const NOT_FOUND = 404;

/** Each sandbox is a virtual machine at Vercel. The key of the account is in `home`. */
export function createVercelSandboxes(home: string): SandboxProvider {
  return createCloudSandboxes({ connect, name: 'vercel', title: 'Vercel' }, home);
}

async function connect(key: string): Promise<Cloud> {
  const account = await openAccount(key);
  const { boxes, options } = account;
  return {
    create: async ({ isTemporary = false }) => {
      const box = await boxes.create({
        ...options,
        image: IMAGE,
        // Vercel sends a call again when the connection breaks. A name can exist only once.
        name: `udon-${Bun.randomUUIDv7()}`,
        persistent: !isTemporary,
        resources: SIZE,
        tags: MARK,
        timeout: AWAKE_MS,
        ...(!isTemporary && { keepLastSnapshots: COPIES, snapshotExpiration: 0 }),
      });
      return openMachine(account, box);
    },
    find: async (name) => {
      const box = await unlessGone(account, async () => boxes.get({ ...options, name }));
      return box !== undefined && isOurs(box) ? openMachine(account, box) : undefined;
    },
  };
}

/** A machine without a copy of its files is gone when it stops, but Vercel still knows its name. */
function isOurs({ persistent, status, tags }: Sandbox): boolean {
  return tags?.['app'] === MARK.app && (persistent || status === 'running');
}

/** A machine that sleeps wakes for each call. */
function openMachine(account: Account, box: Sandbox): CloudMachine {
  return {
    destroy: async () => {
      await unlessGone(account, async () => box.delete({ deleteOrphanSnapshots: true }));
    },
    id: box.name,
    readFile: async (path) => (await box.asUser('root').readFileToBuffer({ path })) ?? undefined,
    sleep: async () => {
      await box.stop();
    },
    start: async (command, listener) => startProgram(box, command, listener),
    stayAwake: async () => {
      const left = Math.max(0, (box.expiresAt?.getTime() ?? 0) - Date.now());
      if (left < AWAKE_MS) {
        await box.extendTimeout(AWAKE_MS - left);
      }
    },
    writeFile: async (file, content) => writeFile(box, file, content),
  };
}

/** Vercel writes files as a user who may not change the project, so root puts it in its place. */
async function writeFile(box: Sandbox, file: string, content: Uint8Array): Promise<void> {
  const upload = `${UPLOADS}/udon-${Bun.randomUUIDv7()}`;
  await box.writeFiles([{ content, path: upload }]);
  const args = ['-c', PLACE, 'udon', upload, file];
  const placed = await box.runCommand({ args, cmd: 'sh', sudo: true });
  if (placed.exitCode !== 0) {
    throw new Error(`Vercel could not write ${file}: ${await placed.stderr()}`);
  }
}

async function unlessGone<T>({ failure }: Account, call: () => Promise<T>): Promise<T | undefined> {
  try {
    return await call();
  } catch (error) {
    if (error instanceof failure && error.response.status === NOT_FOUND) {
      return undefined;
    }
    throw error;
  }
}
