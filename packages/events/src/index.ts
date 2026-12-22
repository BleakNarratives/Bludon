import { z } from "zod";

/** The version of the event stream. A reader refuses a version that it does not know. */
export const STREAM_VERSION = 1;

/** What the session has used so far, over all its turns. */
const usage = z.strictObject({
  cachedTokens: z.number(),
  dollars: z.number(),
  inputTokens: z.number(),
  outputTokens: z.number(),
});

/** Where a command stands that was still running when Udon stopped. */
const leftoverState = z.enum(["gone", "stopped"]);

const outcome = z.enum(["aborted", "done", "failed"]);

const udonEvent = z.discriminatedUnion("type", [
  z.strictObject({
    model: z.string(),
    repo: z.string(),
    resumed: z.boolean(),
    sessionId: z.string(),
    type: z.literal("session_opened"),
    version: z.literal(STREAM_VERSION),
  }),
  z.strictObject({
    command: z.string(),
    state: leftoverState,
    type: z.literal("leftover_command"),
  }),
  z.strictObject({ delta: z.string(), type: z.literal("text") }),
  z.strictObject({ type: z.literal("text_ended") }),
  z.strictObject({
    callId: z.string(),
    /** What the call is about, for example the command or the path. */
    target: z.string(),
    tool: z.string(),
    type: z.literal("tool_started"),
  }),
  z.strictObject({ callId: z.string(), ok: z.boolean(), type: z.literal("tool_ended") }),
  z.strictObject({ attempt: z.number(), reason: z.string(), type: z.literal("retrying") }),
  z.strictObject({
    outcome,
    reason: z.string().optional(),
    type: z.literal("turn_ended"),
    usage,
  }),
]);

export type Usage = Readonly<z.infer<typeof usage>>;
export type LeftoverState = z.infer<typeof leftoverState>;
export type Outcome = z.infer<typeof outcome>;
/** One thing that happened in a session. Every screen reads these, and nothing else. */
export type UdonEvent = Readonly<z.infer<typeof udonEvent>>;

/** Turns an event into one line of the `--json` stream. */
export function encodeEvent(event: UdonEvent): string {
  return `${JSON.stringify(event)}\n`;
}

/** Reads one line of the `--json` stream. Throws when it is not an event that this version knows. */
export function decodeEvent(line: string): UdonEvent {
  return udonEvent.parse(JSON.parse(line));
}
