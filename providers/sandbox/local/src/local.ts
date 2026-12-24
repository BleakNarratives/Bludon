import type { SandboxProvider } from '@udon/provider-api';

import { createContainerSandboxes } from './containers.ts';
import { APPLE, DOCKER, isReady, PODMAN } from './engines.ts';
import type { Engine } from './engines.ts';
import { createFolderSandboxes } from './folders.ts';

/** Apple has the strongest wall, but it comes last while it cannot find names on the network. */
const ORDER: Readonly<Partial<Record<NodeJS.Platform, readonly Engine[]>>> = {
  darwin: [DOCKER, PODMAN, APPLE],
  linux: [PODMAN, DOCKER],
};
const OTHER_ORDER = [DOCKER, PODMAN] as const;

/** Sandboxes on this computer. `local` picks an engine, and `local:<engine>` is one of them. */
export function createLocalSandboxes(home: string): readonly SandboxProvider[] {
  const folders = createFolderSandboxes(home);
  return [
    {
      choose: chooseEngine,
      create: async (wanted) => {
        const provider = await chooseEngine();
        return provider.create(wanted);
      },
      name: 'local',
      reopen: async () => {
        // A session keeps the name of the engine that it got.
      },
    },
    ...[DOCKER, PODMAN, APPLE].map((engine) => createContainerSandboxes(engine)),
    folders,
  ];
}

/** Never takes the plain folder by itself, because the developer would think that there is a wall. */
async function chooseEngine(): Promise<SandboxProvider> {
  const engines = ORDER[process.platform] ?? OTHER_ORDER;
  const checked = await Promise.all(
    engines.map(async (one) => ({ isRunning: await isReady(one), one })),
  );
  const engine = checked.find(({ isRunning }) => isRunning)?.one;
  if (engine === undefined) {
    const names = engines.map(({ title }) => title).join(', ');
    throw new Error(
      `No container engine runs on this computer. Start one of these: ${names}. Or work in your own folder, which protects nothing: udon --sandbox none`,
    );
  }
  return createContainerSandboxes(engine);
}
