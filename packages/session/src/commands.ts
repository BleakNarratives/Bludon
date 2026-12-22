import { createBashToolDefinition, defineTool } from "@earendil-works/pi-coding-agent";
import type { BashOperations } from "@earendil-works/pi-coding-agent";
import type { LeftoverState } from "@udon/events";
import type { Sandbox } from "@udon/provider-api";
import type { JobRecord } from "@udon/workspace";

export interface Leftover {
  readonly command: string;
  readonly state: LeftoverState;
}

/** The bash tool of the agent. It runs in the sandbox, and the record knows each command that runs. */
export function createCommandTool({
  record,
  repo,
  sandbox,
  sessionId,
}: {
  readonly record: JobRecord;
  readonly repo: string;
  readonly sandbox: Sandbox;
  readonly sessionId: string;
}): ReturnType<typeof defineTool> {
  const exec: BashOperations["exec"] = async (command, cwd, options) => {
    let id: number | undefined;
    let exitCode: number | null = null;
    try {
      exitCode = await sandbox.run({
        command,
        cwd,
        env: { ...options.env, PI_CODING_AGENT_DIR: undefined },
        onOutput: options.onData,
        onReady: (handle) => {
          id = record.startCommand(sessionId, command, handle);
        },
        signal: options.signal,
        timeoutSeconds: options.timeout,
      });
      return { exitCode };
    } finally {
      if (id !== undefined) {
        record.endCommand(id, exitCode);
      }
    }
  };
  return defineTool(createBashToolDefinition(repo, { operations: { exec } }));
}

/**
 * Stops the commands that were running when Udon died.
 * They live on without Udon and can still change files, so this runs before the agent continues.
 */
export async function stopLeftovers(
  sessionId: string,
  sandbox: Sandbox,
  record: JobRecord,
): Promise<readonly Leftover[]> {
  return Promise.all(
    record.unfinishedCommands(sessionId).map(async ({ command, handle, id }) => {
      const stopped = await sandbox.stop(handle);
      record.endCommand(id, null);
      return { command, state: stopped ? "stopped" : "gone" } as const;
    }),
  );
}

/** Tells the agent what it cannot see: which commands have no result, and why. */
export function describeLeftovers(leftovers: readonly Leftover[]): string {
  if (leftovers.length === 0) {
    return "";
  }
  const lines = leftovers.map(({ command, state }) =>
    state === "stopped"
      ? `- Udon stopped it before the end: ${command}`
      : `- It ended, but its result is lost: ${command}`,
  );
  return `[Udon] Udon was interrupted while these commands were running:\n${lines.join("\n")}\nThey may have changed files. Check the real state before you run them again.\n\n`;
}
