import path from 'node:path';

import type { Sandbox, SandboxProvider } from '@udon/provider-api';

import { forwardPort } from './forward.ts';
import { createKeyFile } from './key-file.ts';
import type { KeyFile } from './key-file.ts';
import { FOLDER } from './machine.ts';
import type { Cloud, CloudService } from './machine.ts';
import { createOnce } from './once.ts';
import { ask } from './program.ts';
import type { Place } from './program.ts';
import { createMachineRunner } from './runner.ts';

/** Each sandbox is a machine of the company. The key of the account is in `home`. */
export function createCloudSandboxes(service: CloudService, home: string): SandboxProvider {
  const { name, title } = service;
  const key = createKeyFile(home, name);
  let open = createOnce(async () => openCloud(service, key));
  return {
    account: {
      connect: async (given) => {
        const wanted = given.trim();
        if (wanted === '') {
          throw new Error('The key is empty.');
        }
        const connected = connectTo(service, wanted);
        await connected;
        await key.save(wanted);
        open = async () => connected;
      },
      disconnect: async () => {
        await key.delete();
        open = createOnce(async () => openCloud(service, key));
      },
    },
    check: async () => ({ state: (await key.exists()) ? 'ready' : 'unconnected' }),
    create: async (wanted = {}) => {
      const { create } = await open();
      const machine = await create(wanted);
      try {
        await ask({ machine, title }, 'mkdir -p "$1"', [FOLDER]);
      } catch (error) {
        await Promise.allSettled([machine.destroy()]);
        throw error;
      }
      return openMachine({ machine, title });
    },
    isRemote: true,
    name,
    reopen: async (id) => {
      if (id === '') {
        return;
      }
      const { find } = await open();
      const machine = await find(id);
      return machine === undefined ? undefined : openMachine({ machine, title });
    },
    title,
  };
}

async function openCloud(service: CloudService, key: KeyFile): Promise<Cloud> {
  const { name, title } = service;
  if (!(await key.exists())) {
    throw new Error(`Udon has no key for ${title}. Save one: udon login ${name}`);
  }
  return connectTo(service, await key.read());
}

/** Some companies say only "unauthorized", so the message names the company. */
async function connectTo({ connect, title }: CloudService, key: string): Promise<Cloud> {
  try {
    return await connect(key);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Udon could not connect to ${title}: ${reason}`, { cause: error });
  }
}

function openMachine(place: Place): Sandbox {
  const { machine } = place;
  const { destroy, id, readFile, sleep, writeFile } = machine;
  return {
    ...createMachineRunner(place),
    destroy,
    folder: FOLDER,
    forward: async (port) => forwardPort(machine, port),
    id,
    isOnSharedMachine: false,
    readFile: async (file) => readFile(locate(file)),
    suspend: sleep,
    writeFile: async (file, content) => writeFile(locate(file), content),
  };
}

function locate(file: string): string {
  return path.posix.resolve(FOLDER, file);
}
