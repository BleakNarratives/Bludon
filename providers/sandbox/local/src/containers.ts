import path from 'node:path';

import type { Sandbox, SandboxProvider } from '@udon/provider-api';
import { z } from 'zod';

import { createContainerRunner } from './container-runner.ts';
import { ask, explain, isThere, requireReady } from './engines.ts';
import type { Engine } from './engines.ts';
import { closeHost } from './network.ts';

/** Debian with git, curl and Python. The recipe of a project will name an image of its own. */
const IMAGE = 'docker.io/library/buildpack-deps:trixie-scm';
const FOLDER = '/workspace';
/** Empty after each start, so nothing takes an old command for one that runs. */
const STATE = '/run/udon';
const STAY = `mkdir -p ${FOLDER}; exec tail -f /dev/null`;
const NO_FILE = 44;

const READ = `[ -e "$1" ] || exit ${NO_FILE}; exec cat "$1"`;
const WRITE = 'mkdir -p "$(dirname "$1")" && exec cat > "$1"';

/**
 * Each sandbox is a container. No folder of the developer is in it, so a command cannot reach
 * their files. It can reach the internet, but not the computer when the engine can close it.
 */
export function createContainerSandboxes(engine: Engine): SandboxProvider {
  return {
    create: async () => {
      await requireReady(engine);
      const id = Bun.randomUUIDv7();
      const options = ['--detach', '--init', '--tmpfs', STATE, '--entrypoint', 'sh'];
      const { errors, exitCode } = await ask(engine, [
        'run',
        '--name',
        nameOf(id),
        ...options,
        ...engine.options,
        IMAGE,
        '-c',
        STAY,
      ]);
      if (exitCode !== 0) {
        await ask(engine, ['rm', '--force', nameOf(id)]);
        throw await explain(engine, errors);
      }
      return protect(engine, id, 'destroy');
    },
    name: `local:${engine.name}`,
    reopen: async (id) => {
      if (!z.uuidv7().safeParse(id).success || !(await isThere(engine, nameOf(id)))) {
        return;
      }
      const { errors, exitCode } = await ask(engine, ['start', nameOf(id)]);
      if (exitCode !== 0) {
        throw await explain(engine, errors);
      }
      return protect(engine, id, 'suspend');
    },
  };
}

/** Closes the way to the computer before anything runs. Without that, there is no sandbox. */
async function protect(engine: Engine, id: string, undo: 'destroy' | 'suspend'): Promise<Sandbox> {
  const sandbox = openContainer(engine, id);
  if (engine.closesHost) {
    try {
      await closeHost(engine, nameOf(id), IMAGE);
    } catch (error) {
      await sandbox[undo]();
      throw error;
    }
  }
  return sandbox;
}

function nameOf(id: string): string {
  return `udon-${id}`;
}

function openContainer(engine: Engine, id: string): Sandbox {
  const name = nameOf(id);
  const place = (file: string): string => path.posix.resolve(FOLDER, file);
  const shell = (script: string, file: string): readonly string[] => [
    'exec',
    '--interactive',
    name,
    'sh',
    '-c',
    script,
    'udon',
    place(file),
  ];
  return {
    ...createContainerRunner({ container: name, engine, state: STATE }),
    destroy: async () => {
      const { errors, exitCode } = await ask(engine, ['rm', '--force', name]);
      if (exitCode !== 0 && (await isThere(engine, name))) {
        throw await explain(engine, errors);
      }
    },
    folder: FOLDER,
    id,
    isOnSharedMachine: false,
    readFile: async (file) => {
      const { errors, exitCode, output } = await ask(engine, shell(READ, file));
      if (exitCode === NO_FILE) {
        return;
      }
      if (exitCode !== 0) {
        throw await explain(engine, errors);
      }
      return output;
    },
    suspend: async () => {
      const { errors, exitCode } = await ask(engine, ['stop', '--time', '1', name]);
      if (exitCode !== 0) {
        throw await explain(engine, errors);
      }
    },
    writeFile: async (file, content) => {
      const { errors, exitCode } = await ask(engine, shell(WRITE, file), content);
      if (exitCode !== 0) {
        throw await explain(engine, errors);
      }
    },
  };
}
