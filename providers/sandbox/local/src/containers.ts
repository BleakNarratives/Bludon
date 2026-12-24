import path from 'node:path';

import type { Sandbox, SandboxProvider } from '@udon/provider-api';
import { z } from 'zod';

import { createContainerRunner } from './container-runner.ts';
import { ask, checkEngine, explain, isThere, must, requireReady } from './engines.ts';
import type { Engine } from './engines.ts';
import { forwardPort } from './forward.ts';
import { createClearing, findImage, saveImage } from './images.ts';
import { createNetwork, joinNetwork, nameOf as nameNetwork, wakeNetwork } from './network.ts';
import { startContainer } from './start.ts';

/** Debian with git, curl and Python. The recipe of a project will name an image of its own. */
export const IMAGE = 'docker.io/library/buildpack-deps:trixie-scm';
const FOLDER = '/workspace';
/** Empty after each start, so nothing takes an old command for one that runs. */
const STATE = '/run/udon';
const NO_FILE = 44;

const READ = `[ -e "$1" ] || exit ${NO_FILE}; exec cat "$1"`;
const WRITE = 'mkdir -p "$(dirname "$1")" && exec cat > "$1"';

/**
 * Each sandbox is a container. No folder of the developer is in it, so a command cannot reach
 * their files. It can reach the internet, but not the computer when the engine can close it.
 */
export function createContainerSandboxes(engine: Engine): SandboxProvider {
  return {
    check: async () => checkEngine(engine),
    clearSaved: createClearing(engine),
    create: async ({ from, isTemporary = false } = {}) => {
      await requireReady(engine);
      const id = Bun.randomUUIDv7();
      const name = nameOf(id);
      const sandbox = openContainer(engine, id);
      const saved = from === undefined ? undefined : await findImage(engine, IMAGE, from);
      const options = ['--init', '--name', name, '--tmpfs', STATE, ...engine.options];
      try {
        if (engine.closesHost) {
          await createNetwork(engine, name, { image: IMAGE, isTemporary });
          options.push(...joinNetwork(name));
        }
        await startContainer(engine, {
          image: saved ?? IMAGE,
          isTemporary,
          options,
          script: `mkdir -p ${FOLDER}`,
        });
      } catch (error) {
        await Promise.allSettled([sandbox.destroy()]);
        throw error;
      }
      return sandbox;
    },
    name: `local:${engine.name}`,
    reopen: async (id) => {
      const name = nameOf(id);
      if (!z.uuidv7().safeParse(id).success || !(await isThere(engine, name))) {
        return;
      }
      if (engine.closesHost && !(await wakeNetwork(engine, name))) {
        return;
      }
      await must(engine, ['start', name]);
      return openContainer(engine, id);
    },
    title: engine.title,
  };
}

function nameOf(id: string): string {
  return `udon-${id}`;
}

function openContainer(engine: Engine, id: string): Sandbox {
  const name = nameOf(id);
  const names = engine.closesHost ? [name, nameNetwork(name)] : [name];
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
      // The engine keeps a network while another container uses it.
      for (const one of names) {
        const { errors, exitCode } = await ask(engine, ['rm', '--force', one]);
        if (exitCode !== 0 && (await isThere(engine, one))) {
          throw await explain(engine, errors);
        }
      }
    },
    folder: FOLDER,
    // The agent can change every program in its own container, but not in the one with the network.
    forward: async (port) => forwardPort(engine, names.at(-1) ?? name, port),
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
    save: async (state, signal) =>
      saveImage(engine, { base: IMAGE, container: name, name: state, signal }),
    suspend: async () => {
      await must(engine, ['stop', '--time', '1', ...names]);
    },
    writeFile: async (file, content) => {
      const { errors, exitCode } = await ask(engine, shell(WRITE, file), content);
      if (exitCode !== 0) {
        throw await explain(engine, errors);
      }
    },
  };
}
