import type { Sandbox } from '@udon/provider-api';

import type { Place } from './engine.ts';
import { openFolder } from './folder-side.ts';
import type { Git } from './git.ts';
import { openHistory } from './history.ts';
import { openCommits } from './open-commits.ts';
import type { CommitSync } from './open-commits.ts';
import { Privacy } from './privacy.ts';
import { SandboxCommits } from './sandbox-commits.ts';
import { openSandboxFolder } from './sandbox-side.ts';
import type { Trees } from './trees.ts';

export interface PlacesOptions {
  readonly empty: string;
  readonly folder: string;
  readonly git: Git;
  readonly state: string;
  readonly sandbox: Sandbox;
  readonly trees: Trees;
}

export interface Places {
  readonly commits: CommitSync;
  readonly own: Place;
  readonly privacy: Privacy;
  readonly remote: Place;
}

/** Opens both folders of a job, each with what it had the last time. */
export async function openPlaces(options: PlacesOptions): Promise<Places> {
  const { empty, folder, git, sandbox, state, trees } = options;
  const privacy = await new Privacy(state, trees).load();
  const remoteCommits = new SandboxCommits(sandbox, git);
  const openRemote = async (): Promise<Place> => {
    const side = await openSandboxFolder(sandbox, git, remoteCommits);
    const reference = `refs/udon/sandbox/${sandbox.id}`;
    // The files that a new sandbox starts with are no change. The job replaces them.
    const start = async (): Promise<string> => side.read(empty);
    return { history: await openHistory({ git, reference, start, trees }), side };
  };
  const [history, remote] = await Promise.all([
    openHistory({ git, reference: 'refs/udon/folder', start: () => empty, trees }),
    openRemote(),
  ]);
  const commits = await openCommits({
    folder,
    git,
    privacy,
    readFolder: () => history.tree(),
    remote: remoteCommits,
    sandbox,
    state,
    trees,
  });
  return { commits, own: { history, side: openFolder(folder, git, privacy) }, privacy, remote };
}
