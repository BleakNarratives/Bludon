import { createCloudSandboxes, createOnce } from '@udon/cloud-sandbox';
import type { Cloud, CloudMachine } from '@udon/cloud-sandbox';
import type { SandboxProvider } from '@udon/provider-api';
import type { Sandbox } from 'e2b';

import { openAccount } from './account.ts';
import type { Account } from './account.ts';
import { startProgram } from './programs.ts';

/** Only machines with this mark belong to Udon. */
const MARK = { app: 'udon' } as const;
/**
 * E2B does not see that a command runs, so Udon starts this time again while one does. After it, the
 * machine sleeps with its memory. A machine that only this process uses is deleted instead, so a
 * crash leaves none.
 */
const AWAKE_MS = 600_000;
/** The usual machine of E2B has only 512 MB of memory, which is too little to build a project. */
const SIZE = { cpuCount: 4, memoryMB: 4096 } as const;
/** A machine that starts in another way needs a new name here. */
const TEMPLATE = `udon-${SIZE.cpuCount}cpu-${SIZE.memoryMB}mb`;
const ROOT = { user: 'root' } as const;

/** Each sandbox is a virtual machine at E2B. The key of the account is in `home`. */
export function createE2bSandboxes(home: string): SandboxProvider {
  return createCloudSandboxes({ connect, name: 'e2b', title: 'E2B' }, home);
}

async function connect(key: string): Promise<Cloud> {
  const account = await openAccount(key);
  const { boxes, options } = account;
  const prepare = createOnce(async () => prepareTemplate(account));
  return {
    create: async ({ isTemporary = false }) => {
      const box = await boxes.create(await prepare(), {
        ...options,
        lifecycle: isTemporary ? { onTimeout: 'kill' } : { autoResume: true, onTimeout: 'pause' },
        metadata: MARK,
        // Without this, everybody who knows the address of the machine reaches its servers.
        network: { allowPublicTraffic: false },
        timeoutMs: AWAKE_MS,
      });
      return openMachine(account, box);
    },
    find: async (id) => {
      const box = await find(account, id);
      return box === undefined ? undefined : openMachine(account, box);
    },
  };
}

/**
 * Gives the id of the template that all sandboxes start from, and builds it the first time. The name
 * alone is not safe: when the account has no such template, E2B also looks for a public one of
 * somebody else. `getInfo` knows only the templates of the account.
 */
async function prepareTemplate({ errors, image, options, templates }: Account): Promise<string> {
  try {
    const { defaultBuild, templateId } = await templates.getInfo(TEMPLATE, options);
    if (defaultBuild !== undefined) {
      return templateId;
    }
  } catch (error) {
    if (!(error instanceof errors.noTemplate)) {
      throw error;
    }
  }
  const built = await templates.build(image, TEMPLATE, { ...options, ...SIZE });
  return built.templateId;
}

/** Wakes the machine. Gives nothing for one that is gone, or that Udon did not make. */
async function find({ boxes, errors, options }: Account, id: string): Promise<Sandbox | undefined> {
  const wake = { ...options, timeoutMs: AWAKE_MS };
  try {
    const { metadata } = await boxes.getInfo(id, options);
    return metadata['app'] === MARK.app ? await boxes.connect(id, wake) : undefined;
  } catch (error) {
    if (error instanceof errors.gone) {
      return undefined;
    }
    if (error instanceof errors.hung) {
      return boxes.connect(id, { ...wake, onResume: 'reboot' });
    }
    throw error;
  }
}

function openMachine(account: Account, box: Sandbox): CloudMachine {
  const { errors } = account;
  return {
    destroy: async () => {
      await box.kill();
    },
    id: box.sandboxId,
    readFile: async (file) => {
      try {
        return await box.files.read(file, { ...ROOT, format: 'bytes' });
      } catch (error) {
        if (error instanceof errors.noFile) {
          return;
        }
        throw error;
      }
    },
    sleep: async () => {
      await box.pause();
    },
    start: async (command, listener) => startProgram(box, account, { command, listener }),
    stayAwake: async () => box.setTimeout(AWAKE_MS),
    writeFile: async (file, content) => {
      await box.files.write(file, new Uint8Array(content), ROOT);
    },
  };
}
