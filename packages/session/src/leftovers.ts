import type { LeftoverState } from '@udon/events';
import type { CommandRunner } from '@udon/provider-api';
import type { JobRecord } from '@udon/workspace';

export interface Leftover {
  readonly command: string;
  readonly state: LeftoverState;
}

/** What the commands of a session leave behind. At its end, their servers stop. */
export interface Background extends AsyncDisposable {
  readonly leftovers: readonly Leftover[];
  /** The same session opens again at once, so its servers go on. */
  readonly keepServers: () => void;
}

export async function openBackground(
  sessionId: string,
  runner: CommandRunner,
  record: JobRecord,
): Promise<Background> {
  const interrupted = await stopLeftovers(sessionId, runner, record);
  const servers = record
    .stoppedServers(sessionId)
    .map((command) => ({ command, state: 'server' }) as const);
  let keepsServers = false;
  return {
    keepServers: () => {
      keepsServers = true;
    },
    leftovers: [...interrupted, ...servers],
    [Symbol.asyncDispose]: async () => {
      if (!keepsServers) {
        await stopServers(sessionId, runner, record);
      }
    },
  };
}

/**
 * Stops what the commands of the agent left in the background, for example a server.
 * Nobody would stop it later, and it would keep its port.
 */
async function stopServers(
  sessionId: string,
  runner: CommandRunner,
  record: JobRecord,
): Promise<void> {
  const ended = record.endedCommands(sessionId);
  const running = new Set(await runner.findRunning(ended.map(({ handle }) => handle)));
  await Promise.all(
    ended.map(async ({ handle, id }) => {
      const isStopped = running.has(handle) && (await runner.stop(handle));
      record.closeCommand(id, isStopped);
    }),
  );
}

/**
 * Stops the commands that were running when Udon died.
 * They live on without Udon and can still change files, so this runs before the agent continues.
 */
async function stopLeftovers(
  sessionId: string,
  runner: CommandRunner,
  record: JobRecord,
): Promise<readonly Leftover[]> {
  return Promise.all(
    record.unfinishedCommands(sessionId).map(async ({ command, handle, id }) => {
      const stopped = await runner.stop(handle);
      record.endCommand(id, null);
      return { command, state: stopped ? 'stopped' : 'gone' } as const;
    }),
  );
}

/** Tells the agent what it cannot see: which commands have no result, and what runs no more. */
export function describeLeftovers(leftovers: readonly Leftover[]): string {
  const [servers = [], lost = []] = [true, false].map((isServer) =>
    leftovers.filter(({ state }) => (state === 'server') === isServer),
  );
  const parts: string[] = [];
  if (lost.length > 0) {
    const lines = lost.map(({ command, state }) =>
      state === 'stopped'
        ? `- Udon stopped it before the end: ${command}`
        : `- It ended, but its result is lost: ${command}`,
    );
    parts.push(
      `[Udon] Udon was interrupted while these commands were running:\n${lines.join('\n')}\nThey may have changed files. Check the real state before you run them again.\n\n`,
    );
  }
  if (servers.length > 0) {
    const lines = servers.map(({ command }) => `- ${command}`);
    parts.push(
      `[Udon] The developer left, and Udon stopped what these commands had started in the background:\n${lines.join('\n')}\nStart it again only when the work needs it.\n\n`,
    );
  }
  return parts.join('');
}
