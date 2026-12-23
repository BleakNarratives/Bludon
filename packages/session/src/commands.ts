import { createBashToolDefinition, defineTool } from '@earendil-works/pi-coding-agent';
import type { LeftoverState } from '@udon/events';
import type { CommandRequest, CommandRunner } from '@udon/provider-api';
import type { JobRecord } from '@udon/workspace';

import { openOutputFile } from './output.ts';
import type { Workplace } from './workplace.ts';

export interface Leftover {
  readonly command: string;
  readonly state: LeftoverState;
}

export const DEFAULT_TIMEOUT_SECONDS = 300;
/** The agent learns the time of a command only when it was slow. */
const SLOW_SECONDS = 30;
const MS_PER_SECOND = 1000;

interface CommandToolOptions {
  readonly record: JobRecord;
  readonly place: Workplace;
  readonly sessionId: string;
}

/** The bash tool of the agent. The runner runs it, and the record knows each command that runs. */
export function createCommandTool(options: CommandToolOptions): ReturnType<typeof defineTool> {
  const base = createBashToolDefinition(options.place.folder);
  return defineTool({
    ...base,
    description: `Runs a bash command in the repository and gives its output. It stops after ${DEFAULT_TIMEOUT_SECONDS} seconds unless you set timeout.`,
    execute: async (...call) => {
      const [, { command, timeout }, signal] = call;
      const output = await openOutputFile(createSave(options.place));
      const start = performance.now();
      const timeoutSeconds = timeout ?? DEFAULT_TIMEOUT_SECONDS;
      const end = await runCommand(options, {
        command,
        onOutput: output.add,
        signal,
        timeoutSeconds,
      });
      const seconds = Math.round((performance.now() - start) / MS_PER_SECOND);
      const text = (await output.finish()) || '(no output)';
      const notes = [
        describeEnd(end, timeoutSeconds),
        seconds >= SLOW_SECONDS ? `[It took ${seconds} seconds.]` : '',
      ];
      const answer = [text, ...notes].filter((line) => line !== '').join('\n');
      if (end !== 0) {
        throw new Error(answer);
      }
      return { content: [{ text: answer, type: 'text' }], details: undefined };
    },
  });
}

/** A long output goes into the sandbox, but not into the files of the project. */
function createSave({
  files,
  folder,
}: Workplace): ((content: Uint8Array) => Promise<string>) | undefined {
  return (
    files &&
    (async (content) => {
      const file = `${folder}/.git/udon/output-${Bun.randomUUIDv7()}.log`;
      await files.write(file, content);
      return file;
    })
  );
}

/** Gives the exit code, or the reason why the command did not come to its end. */
async function runCommand(
  { place, record, sessionId }: CommandToolOptions,
  request: Pick<CommandRequest, 'command' | 'onOutput' | 'signal' | 'timeoutSeconds'>,
): Promise<number | string> {
  let id: number | undefined;
  let exitCode: number | null = null;
  try {
    exitCode = await place.runner.run({
      ...request,
      cwd: place.folder,
      env: { ...place.env, PI_CODING_AGENT_DIR: undefined },
      onReady: (handle) => {
        id = record.startCommand(sessionId, request.command, handle);
      },
    });
    return exitCode;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  } finally {
    if (id !== undefined) {
      record.endCommand(id, exitCode);
    }
  }
}

function describeEnd(end: number | string, timeoutSeconds: number): string {
  if (end === 0) {
    return '';
  }
  if (typeof end === 'number') {
    return `[exit code ${end}]`;
  }
  return end.startsWith('timeout:')
    ? `[Udon stopped the command and all that it started after ${timeoutSeconds} seconds. If it needs longer, set a larger timeout. Start a server in the background, in a call of its own.]`
    : `[${end}]`;
}

/**
 * Stops the commands that were running when Udon died.
 * They live on without Udon and can still change files, so this runs before the agent continues.
 */
export async function stopLeftovers(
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

/** Tells the agent what it cannot see: which commands have no result, and why. */
export function describeLeftovers(leftovers: readonly Leftover[]): string {
  if (leftovers.length === 0) {
    return '';
  }
  const lines = leftovers.map(({ command, state }) =>
    state === 'stopped'
      ? `- Udon stopped it before the end: ${command}`
      : `- It ended, but its result is lost: ${command}`,
  );
  return `[Udon] Udon was interrupted while these commands were running:\n${lines.join('\n')}\nThey may have changed files. Check the real state before you run them again.\n\n`;
}
