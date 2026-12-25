import type { Sandbox } from '@udon/provider-api';

/** A saved state has the commits of the day when it was made. The sync brings those of today. */
export async function forgetCommits(sandbox: Sandbox): Promise<void> {
  await sandbox.run({
    command: 'rm -rf .git',
    cwd: sandbox.folder,
    env: {},
    onOutput: () => {
      // It says nothing.
    },
    onReady: () => {
      // It is over before anything else starts.
    },
  });
}
