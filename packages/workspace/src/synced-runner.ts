import type { CommandRunner } from '@udon/provider-api';

const COMMAND_LOOK_MS = 1000;

export interface SyncedRunnerOptions {
  readonly runner: CommandRunner;
  readonly syncFolder: () => Promise<void>;
  readonly syncAll: () => Promise<void>;
  readonly onError: (error: unknown) => void;
}

/** Runs commands in the runner. A command sees each save that was made before it started. */
export function createSyncedRunner(options: SyncedRunnerOptions): CommandRunner {
  const { onError, runner, syncAll, syncFolder } = options;
  return {
    findRunning: runner.findRunning,
    run: async (request) => {
      await syncFolder();
      const ended = Promise.withResolvers<true>();
      const looking = lookUntil(ended.promise, syncAll, onError);
      try {
        return await runner.run(request);
      } finally {
        ended.resolve(true);
        await looking;
        await syncAll();
      }
    },
    stop: async (handle) => {
      const stopped = await runner.stop(handle);
      await syncAll();
      return stopped;
    },
  };
}

/** Shows what a long command changes while it still runs. */
async function lookUntil(
  ended: Promise<true>,
  look: () => Promise<void>,
  onError: (error: unknown) => void,
): Promise<void> {
  while ((await Promise.race([ended, Bun.sleep(COMMAND_LOOK_MS)])) !== true) {
    try {
      await look();
    } catch (error) {
      onError(error);
    }
  }
}
