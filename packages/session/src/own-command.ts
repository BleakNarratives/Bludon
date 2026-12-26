import type { AgentSession } from '@earendil-works/pi-coding-agent';
import { OWN_COMMAND } from '@udon/events';
import type { UdonEvent } from '@udon/events';

import { runCommand } from './commands.ts';
import type { ToolOptions } from './commands.ts';

type BashResult = Awaited<ReturnType<AgentSession['executeBash']>>;
type Ended = Extract<UdonEvent, { type: 'tool_ended' }>;

export interface OwnCommandOptions extends ToolOptions {
  readonly onEvent: (event: UdonEvent) => void;
  readonly pi: AgentSession;
}

/**
 * Runs a command of the developer where the agent works. Pi keeps the output, and the agent sees it
 * with its next message.
 */
export async function runOwnCommand(options: OwnCommandOptions, command: string): Promise<void> {
  const { onEvent, pi } = options;
  const callId = Bun.randomUUIDv7();
  onEvent({ callId, target: command, tool: OWN_COMMAND, type: 'tool_started' });
  try {
    const result = await pi.executeBash(command, undefined, {
      operations: {
        // Udon runs it, so that it stays in the sandbox. It has no time limit: esc stops it.
        exec: async (...call) => {
          const [text, , { onData, signal }] = call;
          const end = await runCommand(options, { command: text, onOutput: onData, signal });
          if (typeof end === 'string') {
            throw new TypeError(end);
          }
          return { exitCode: end };
        },
      },
    });
    onEvent(describeEnd(callId, result));
  } catch (error) {
    const output = error instanceof Error ? error.message : String(error);
    onEvent({ callId, ok: false, output, type: 'tool_ended' });
  }
}

/** Tells an earlier command again. */
export function toOwnCommand(
  message: Extract<AgentSession['messages'][number], { role: 'bashExecution' }>,
): readonly UdonEvent[] {
  const callId = `own-${message.timestamp}`;
  return [
    { callId, target: message.command, tool: OWN_COMMAND, type: 'tool_started' },
    describeEnd(callId, message),
  ];
}

function describeEnd(
  callId: string,
  { cancelled, exitCode, output }: Pick<BashResult, 'cancelled' | 'exitCode' | 'output'>,
): Ended {
  const ok = exitCode === 0 && !cancelled;
  const reason = cancelled ? '[aborted]' : `[exit code ${exitCode ?? 'unknown'}]`;
  const lines = [output.trimEnd() || '(no output)', ...(ok ? [] : [reason])];
  return { callId, ok, output: lines.join('\n'), type: 'tool_ended' };
}
