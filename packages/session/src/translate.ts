import type { AgentSessionEvent, SessionStats } from "@earendil-works/pi-coding-agent";
import type { UdonEvent, Usage } from "@udon/events";

/** The argument that says best what a tool call is about. */
const TARGET_KEYS = ["command", "path", "pattern"] as const;

/** Turns an event of Pi into an event of Udon. Gives nothing for the events that no screen needs. */
export function translate(event: AgentSessionEvent): UdonEvent | undefined {
  switch (event.type) {
    case "message_update": {
      const update = event.assistantMessageEvent;
      if (update.type === "text_delta") {
        return { delta: update.delta, type: "text" };
      }
      return update.type === "text_end" ? { type: "text_ended" } : undefined;
    }
    case "tool_execution_start": {
      return {
        callId: event.toolCallId,
        target: describeTarget(event.args),
        tool: event.toolName,
        type: "tool_started",
      };
    }
    case "tool_execution_end": {
      return { callId: event.toolCallId, ok: !event.isError, type: "tool_ended" };
    }
    case "auto_retry_start": {
      return { attempt: event.attempt, reason: event.errorMessage, type: "retrying" };
    }
    default: {
      return undefined;
    }
  }
}

export function toUsage({ cost, tokens }: SessionStats): Usage {
  return {
    cachedTokens: tokens.cacheRead,
    dollars: cost,
    inputTokens: tokens.input + tokens.cacheWrite,
    outputTokens: tokens.output,
  };
}

function describeTarget(args: unknown): string {
  if (typeof args !== "object" || args === null) {
    return "";
  }
  const values = new Map<string, unknown>(Object.entries(args));
  for (const key of TARGET_KEYS) {
    const value = values.get(key);
    if (typeof value === "string") {
      return value;
    }
  }
  return "";
}
