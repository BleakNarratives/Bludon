import type { CommandRunner } from '@udon/provider-api';
import { prepareCopyDelivery } from '@udon/workspace';

import type { Workplace } from './workplace.ts';

export interface OwnFolderOptions {
  readonly folder: string;
  readonly runner: CommandRunner;
  /** The session had a sandbox and a copy before, and it works in that copy now. */
  readonly copyOf?: { readonly project: string; readonly state: string } | undefined;
}

/** Works right on this computer, without a wall. */
export function openOwnFolder({ copyOf, folder, runner }: OwnFolderOptions): Workplace {
  return {
    describe: () => ({ folder }),
    env: Bun.env,
    folder,
    isCopy: copyOf !== undefined,
    keep: () => {
      // The files belong to the developer.
    },
    ownFolder: folder,
    ...(copyOf !== undefined && {
      prepareDelivery: async () =>
        prepareCopyDelivery({ folder, state: copyOf.state }, copyOf.project),
    }),
    runner,
    sandbox: null,
    stayAwake: () => {
      // The computer of the developer does not stop.
    },
    [Symbol.asyncDispose]: async () => {
      // There is nothing to close.
    },
  };
}
