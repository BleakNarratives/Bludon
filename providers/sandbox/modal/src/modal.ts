import { createCloudSandboxes } from '@udon/cloud-sandbox';
import type { Cloud, CloudMachine } from '@udon/cloud-sandbox';
import type { SandboxProvider } from '@udon/provider-api';
import type { Sandbox } from 'modal';

import { openAccount } from './account.ts';
import type { Account } from './account.ts';
import { startProgram } from './programs.ts';

/** Only machines with this mark belong to Udon. */
const MARK = { app: 'udon' } as const;
/** Modal sees that a command runs. This long after the last one, the machine sleeps. */
const IDLE_MS = 600_000;
/** The longest that Modal allows. After it, a machine sleeps even while a command runs. */
const LIFE_MS = 86_400_000;
/** A machine that only this process uses is never needed for so long, so a crash leaves none. */
const TEMPORARY_LIFE_MS = 3_600_000;
/** A command that runs when the machine goes to sleep gets this time to end. */
const DRAIN_MS = 5000;
const SECOND_MS = 1000;
/** Only a machine with these can sleep. It wakes with its files, but without its programs. */
const SESSION = Object.fromEntries([
  ['drain_timeout_secs', DRAIN_MS / SECOND_MS],
  ['persistent_sandbox_session_idle_timeout', IDLE_MS / SECOND_MS],
  ['persistent_sandbox_session_timeout', LIFE_MS / SECOND_MS],
]);
/** The account pays for this, or for what a machine really uses when that is more. */
const SIZE = { cpu: 1, memoryMiB: 2048 } as const;
/** Debian with git, curl and Python. */
const IMAGE = 'buildpack-deps:trixie-scm';
/** The code of gRPC for a thing that does not exist. */
const NOT_FOUND = 5;

/** Each sandbox is a machine at Modal. The key of the account is in `home`. */
export function createModalSandboxes(home: string): SandboxProvider {
  return createCloudSandboxes({ connect, name: 'modal', title: 'Modal' }, home);
}

async function connect(key: string): Promise<Cloud> {
  const account = await openAccount(key);
  const { app, client } = account;
  return {
    create: async ({ isTemporary = false }) => {
      const life = isTemporary
        ? { idleTimeoutMs: IDLE_MS, timeoutMs: TEMPORARY_LIFE_MS }
        : { experimentalOptions: SESSION, experimentalPersistent: true };
      const image = client.images.fromRegistry(IMAGE);
      const box = await client.sandboxes.create(app, image, { ...life, ...SIZE, tags: MARK });
      return openMachine(account, box);
    },
    find: async (id) => {
      const box = await client.sandboxes.fromId(id);
      return (await isOurs(account, box)) ? openMachine(account, box) : undefined;
    },
  };
}

/** Gives false for a machine that is gone, or that Udon did not make. */
async function isOurs(account: Account, box: Sandbox): Promise<boolean> {
  try {
    const [code, tags] = await Promise.all([box.poll(), box.getTags()]);
    return code === null && tags['app'] === MARK.app;
  } catch (error) {
    if (isGone(account, error)) {
      return false;
    }
    throw error;
  }
}

/** A machine that sleeps wakes for each call. */
function openMachine(account: Account, box: Sandbox): CloudMachine {
  return {
    destroy: async () => {
      try {
        await box.terminate();
      } catch (error) {
        if (!isGone(account, error)) {
          throw error;
        }
      }
    },
    id: box.sandboxId,
    readFile: async (file) => {
      try {
        return await box.filesystem.readBytes(file);
      } catch (error) {
        if (error instanceof account.errors.noFile) {
          return;
        }
        throw error;
      }
    },
    sleep: async () => box.experimentalPause({ wait: true }),
    start: async (command, listener) => startProgram(box, command, listener),
    writeFile: async (file, content) => box.filesystem.writeBytes(content, file),
  };
}

function isGone({ errors }: Account, error: unknown): boolean {
  return (
    error instanceof errors.gone ||
    (error instanceof Error && 'code' in error && error.code === NOT_FOUND)
  );
}
