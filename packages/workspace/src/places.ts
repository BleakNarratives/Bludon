import type { Sandbox } from '@udon/provider-api';

import type { Place } from './engine.ts';
import { openFolder } from './folder-side.ts';
import type { Git } from './git.ts';
import { openHistory } from './history.ts';
import { openSandboxFolder } from './sandbox-side.ts';
import type { Trees } from './trees.ts';

export interface PlacesOptions {
  readonly empty: string;
  readonly folder: string;
  readonly git: Git;
  readonly sandbox: Sandbox;
  readonly trees: Trees;
}

/** Opens both folders of a job, each with what it had the last time. */
export async function openPlaces(
  options: PlacesOptions,
): Promise<{ readonly own: Place; readonly remote: Place }> {
  const { empty, folder, git, sandbox, trees } = options;
  const openRemote = async (): Promise<Place> => {
    const side = await openSandboxFolder(sandbox, git);
    const reference = `refs/udon/sandbox/${sandbox.id}`;
    // The files that a new sandbox starts with are no change. The job replaces them.
    const start = async (): Promise<string> => side.read(empty);
    return { history: await openHistory({ git, reference, start, trees }), side };
  };
  const [history, remote] = await Promise.all([
    openHistory({ git, reference: 'refs/udon/folder', start: () => empty, trees }),
    openRemote(),
  ]);
  return { own: { history, side: openFolder(folder, git) }, remote };
}
