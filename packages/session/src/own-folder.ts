import type { CommandRunner } from '@udon/provider-api';
import { prepareCopyDelivery } from '@udon/workspace';

import { findState, NO_SANDBOX } from './job-places.ts';
import { copyFor, leaveProject } from './leave-project.ts';
import type { LeaveOptions } from './leave-project.ts';
import type { Workplace } from './workplace.ts';

export interface OwnFolderOptions {
  /** What a copy of its own needs. Missing when the session has one. */
  readonly leaving?: LeaveOptions;
  readonly folder: string;
  readonly runner: CommandRunner;
  /** The session had a sandbox and a copy before, and it works in that copy now. */
  readonly copyOf?: { readonly project: string; readonly state: string } | undefined;
}

/** Works right on this computer, without a wall. */
export function openOwnFolder({ copyOf, folder, leaving, runner }: OwnFolderOptions): Workplace {
  return {
    describe: () => ({ folder }),
    env: Bun.env,
    folder,
    isCopy: copyOf !== undefined,
    keep: () => {
      // The files belong to the developer.
    },
    ...(leaving !== undefined && { leaveProject: async () => leaveProject(leaving) }),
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

/** Starts a session in a copy of its own, because nobody looks at its work. */
export async function openNewCopy(
  leaving: LeaveOptions,
  runner: CommandRunner,
): Promise<Workplace> {
  const { home, project, record, sessionId } = leaving;
  const folder = await copyFor(leaving);
  return {
    ...openOwnFolder({ copyOf: { project, state: findState(home, sessionId) }, folder, runner }),
    keep: () => {
      record.saveJob(sessionId, { folder, provider: NO_SANDBOX, sandbox: '' });
    },
  };
}
