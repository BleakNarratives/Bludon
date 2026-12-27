import type { Sandbox } from '@daytona/sdk/v2';
import { createCloudSandboxes, createOnce } from '@udon/cloud-sandbox';
import type { Cloud, CloudMachine } from '@udon/cloud-sandbox';
import type { SandboxProvider } from '@udon/provider-api';

import { openAccount } from './account.ts';
import type { Account } from './account.ts';
import { startProgram, whenAwake } from './programs.ts';

/** Only machines with this mark belong to Udon. */
const MARK = { app: 'udon' } as const;
/** Daytona sees that a command runs. This long after the last one, the machine sleeps. */
const IDLE_SECONDS = 600;
/**
 * A server that the agent left running keeps a machine awake too. So the machine also sleeps this
 * long after Udon last ran a command. A machine that only this process uses is deleted instead, so
 * a crash leaves none.
 */
const LIFE_SECONDS = 3600;
/** The account pays for the first of each pair. The rest is there when Daytona has it free. */
const SIZE = { cpu: 2, cpuMax: 4, memoryMaxMib: 8192, memoryMib: 4096 } as const;
/** Debian with git, curl and Python. */
const IMAGE = 'buildpack-deps:trixie-scm';
const GONE: ReadonlySet<string> = new Set(['destroyed', 'destroying', 'error']);
const ASLEEP: ReadonlySet<string> = new Set(['paused', 'pausing', 'stopped', 'stopping']);

/** Each sandbox is a virtual machine at Daytona. The key of the account is in `home`. */
export function createDaytonaSandboxes(home: string): SandboxProvider {
  return createCloudSandboxes({ connect, name: 'daytona', title: 'Daytona' }, home);
}

async function connect(key: string): Promise<Cloud> {
  const account = await openAccount(key);
  const { client } = account;
  // Machines start only from an image in the account. A name belongs to one project, and the same
  // Name gives the image that is there already.
  const prepare = createOnce(async () => client.images.pull(IMAGE, { name: 'udon-trixie-scm' }));
  return {
    create: async ({ isTemporary = false }) => {
      const image = await prepare();
      const end = isTemporary ? 'delete' : 'pause';
      const box = await client.create(image.id, {
        labels: MARK,
        lifecyclePolicy: {
          idleExpirySeconds: IDLE_SECONDS,
          onIdleTimeout: end,
          onTimeout: end,
          timeoutSeconds: LIFE_SECONDS,
          wakeOnRequest: !isTemporary,
        },
        persistent: !isTemporary,
        resources: SIZE,
        user: 'root',
      });
      return openMachine(account, box);
    },
    find: async (id) => {
      const box = await find(account, id);
      return box === undefined ? undefined : openMachine(account, box);
    },
  };
}

/** Gives nothing for a machine that is gone, or that Udon did not make. */
async function find({ client, errors }: Account, id: string): Promise<Sandbox | undefined> {
  try {
    const box = await client.get(id);
    return box.labels?.['app'] === MARK.app && !GONE.has(box.state) ? box : undefined;
  } catch (error) {
    if (error instanceof errors.gone) {
      return undefined;
    }
    throw error;
  }
}

/** A machine that sleeps wakes for each call. */
function openMachine(account: Account, box: Sandbox): CloudMachine {
  const { errors } = account;
  return {
    destroy: async () => {
      try {
        await box.delete();
      } catch (error) {
        if (!(error instanceof errors.gone)) {
          throw error;
        }
      }
    },
    id: box.id,
    readFile: async (file) => {
      try {
        return await whenAwake(account, async () => box.fs.readBytes(file));
      } catch (error) {
        if (error instanceof errors.noFile) {
          return;
        }
        throw error;
      }
    },
    sleep: async () => {
      try {
        await box.pause();
      } catch (error) {
        await box.refreshData();
        if (!ASLEEP.has(box.state)) {
          throw error;
        }
      }
    },
    start: async (command, listener) => startProgram(box, account, { command, listener }),
    stayAwake: async () => {
      await box.updateLifecyclePolicy({ timeoutSeconds: LIFE_SECONDS });
    },
    writeFile: async (file, content) => {
      await whenAwake(account, async () => box.fs.writeBytes(file, content));
    },
  };
}
