import { z } from "zod";

/** The version of the event stream. A reader refuses a version that it does not know. */
export const STREAM_VERSION = 3;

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
    /** The name of the model for a person. */
    modelName: z.string(),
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
  z.strictObject({
    callId: z.string(),
    ok: z.boolean(),
    /** What the agent got back. A long output is cut. */
    output: z.string(),
    type: z.literal("tool_ended"),
  }),
  /** A message of the developer. It comes only in the history, because a screen knows what it sends. */
  z.strictObject({ text: z.string(), type: z.literal("user_message") }),
  /** A short answer to a message that arrived while the agent worked. The work goes on. */
  z.strictObject({ message: z.string(), text: z.string(), type: z.literal("quick_answer") }),
  /** The agent has read a message that arrived while it worked. */
  z.strictObject({ message: z.string(), type: z.literal("message_read") }),
  /** How full the memory of the model is. Null when the engine does not know it yet. */
  z.strictObject({ percent: z.number().nullable(), type: z.literal("context") }),
  /** How much of the subscription is used. A limit is missing when the provider does not name it. */
  z.strictObject({
    sessionPercent: z.number().optional(),
    type: z.literal("limits"),
    weekPercent: z.number().optional(),
  }),
  z.strictObject({ attempt: z.number(), reason: z.string(), type: z.literal("retrying") }),
  z.strictObject({
    outcome,
    reason: z.string().optional(),
    type: z.literal("turn_ended"),
    usage,
  }),
]);

/** Removes colours and control characters, so that a model or a file cannot control the terminal. */
export function clean(text: string): string {
  return Bun.stripANSI(text).replaceAll(/[^\P{Cc}\n\t]/gu, "");
}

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
