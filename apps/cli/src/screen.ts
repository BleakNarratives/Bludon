import { styleText } from "node:util";

import type { UdonEvent } from "@udon/events";

const MAX_TARGET = 100;

/** Prints events as plain lines, for a person. */
export function createPlainScreen(print: (text: string) => void): (event: UdonEvent) => void {
  const calls = new Map<string, string>();
  return (event) => {
    if (event.type === "tool_started") {
      calls.set(event.callId, `${event.tool} ${shorten(event.target)}`);
    }
    const line = describe(event, calls);
    if (line !== undefined) {
      print(line);
    }
    if (event.type === "tool_ended") {
      calls.delete(event.callId);
    }
  };
}

/** Gives the text for one event, or nothing when the person need not see it. */
function describe(event: UdonEvent, calls: ReadonlyMap<string, string>): string | undefined {
  switch (event.type) {
    case "session_opened": {
      const verb = event.resumed ? "Resumed" : "Started";
      return dim(`${verb} session ${event.sessionId} with ${event.model}`);
    }
    case "leftover_command": {
      const what =
        event.state === "stopped"
          ? "Stopped a command that was still running"
          : "Lost the result of a command";
      return dim(`${what}: ${shorten(event.command)}`);
    }
    case "text": {
      return clean(event.delta);
    }
    case "text_ended": {
      return "\n";
    }
    case "tool_started": {
      return dim(`> ${calls.get(event.callId) ?? event.tool}`);
    }
    case "tool_ended": {
      return event.ok ? undefined : red(`x ${calls.get(event.callId) ?? "tool"}`);
    }
    case "retrying": {
      return dim(`Trying again (${event.attempt}): ${event.reason}`);
    }
    case "turn_ended": {
      return describeEnd(event);
    }
  }
}

function describeEnd({ outcome, reason }: UdonEvent & { type: "turn_ended" }): string | undefined {
  if (outcome === "failed") {
    return red(`Failed: ${reason ?? "unknown reason"}`);
  }
  return outcome === "aborted" ? dim("Stopped.") : undefined;
}

function dim(text: string): string {
  return `${styleText("dim", clean(text), { stream: process.stdout })}\n`;
}

function red(text: string): string {
  return `${styleText("red", clean(text), { stream: process.stdout })}\n`;
}

/** Removes control characters, so that a model or a file cannot control the terminal. */
export function clean(text: string): string {
  return text.replaceAll(/[^\P{Cc}\n\t]/gu, "");
}

function shorten(text: string): string {
  const line = text.replaceAll(/\s+/gu, " ").trim();
  return line.length > MAX_TARGET ? `${line.slice(0, MAX_TARGET - 1)}…` : line;
}
