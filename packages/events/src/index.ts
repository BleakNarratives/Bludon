import { z } from 'zod';

import { check } from './check.ts';
import { decision } from './decision.ts';
import { fleet, partNews } from './fleet.ts';
import { flow } from './flow.ts';

export * from './dropped-file.ts';
export { GUEST_MARK, isFromGuest } from './guest.ts';
export type { GuestStep, Picture } from './guest.ts';
export { OWN_COMMAND } from './own-command.ts';
export { MODES } from './permission.ts';
export type { CallQuestion, Mode } from './permission.ts';
export { readCheck } from './check.ts';
export type { Check } from './check.ts';
export { readDecisions } from './decision.ts';
export type { Decision } from './decision.ts';
export { describePause, findPaused } from './flow.ts';
export type { Flow, FlowJob } from './flow.ts';
export { FleetStory } from './fleet.ts';
export type { PartNews, Piece, Fleet, FleetCheck, FleetFinding, FleetPart } from './fleet.ts';
export { WorkLeftError } from './work-left.ts';

/** The version of the event stream. A reader refuses a version that it does not know. */
export const STREAM_VERSION = 19;

/** What the session has used so far, over all its turns. */
const usage = z.strictObject({
  cachedTokens: z.number(),
  dollars: z.number(),
  inputTokens: z.number(),
  outputTokens: z.number(),
});

/**
 * Where a command stands that was still running when Udon stopped.
 * `server` had ended, and Udon stopped what it left in the background when the developer left.
 */
const leftoverState = z.enum(['gone', 'server', 'stopped']);

/** Why a file waits for the developer. */
const fileQuestion = z.strictObject({
  kind: z.enum(['deleted', 'in-the-way', 'link-outside', 'old-text', 'same-lines']),
  path: z.string(),
});

/** One thing about the work that the developer does not know, from a second look at it. */
const sideNote = z.strictObject({
  /** `choice` is something that the agent decided and did not say. `fact` is how something works. */
  kind: z.enum(['choice', 'fact']),
  points: z.array(z.string()),
  /** The line of the work that shows it. */
  proof: z.string(),
  title: z.string(),
});

const outcome = z.enum(['aborted', 'done', 'failed']);

const udonEvent = z.discriminatedUnion('type', [
  z.strictObject({
    /** Where the developer finds the files of the session. */
    folder: z.string(),
    /** The folder is a copy of the project. The session does not work in the project itself. */
    isCopy: z.boolean(),
    model: z.string(),
    /** The name of the model for a person. */
    modelName: z.string(),
    repo: z.string(),
    resumed: z.boolean(),
    /** The sandbox provider. Null when the session works in `repo` itself. */
    sandbox: z.string().nullable(),
    sessionId: z.string(),
    type: z.literal('session_opened'),
    version: z.literal(STREAM_VERSION),
  }),
  z.strictObject({
    command: z.string(),
    state: leftoverState,
    type: z.literal('leftover_command'),
  }),
  /** What the developer has to settle now, because their folder and the sandbox differ there. */
  z.strictObject({
    areCommitsApart: z.boolean(),
    /** The commits of the agent hold a private file or a link out of the project. */
    areCommitsUnsafe: z.boolean(),
    questions: z.array(fileQuestion),
    type: z.literal('files_waiting'),
  }),
  /** A step of the recipe that gets the sandbox ready. */
  z.strictObject({
    /** The end of the output, after a failure. */
    reason: z.string(),
    seconds: z.number(),
    state: z.enum(['failed', 'ready', 'starts']),
    /** What it installs. */
    title: z.string(),
    type: z.literal('environment'),
  }),
  /** The files did not sync. Udon tries it again. */
  z.strictObject({ reason: z.string(), type: z.literal('sync_failed') }),
  z.strictObject({ delta: z.string(), type: z.literal('text') }),
  z.strictObject({ type: z.literal('text_ended') }),
  z.strictObject({
    callId: z.string(),
    /** What the call is about, for example the command or the path. */
    target: z.string(),
    tool: z.string(),
    type: z.literal('tool_started'),
  }),
  /** The last lines of a command that still runs. They take the place of the ones before. */
  z.strictObject({ callId: z.string(), tail: z.string(), type: z.literal('tool_output') }),
  z.strictObject({
    callId: z.string(),
    ok: z.boolean(),
    /** What the agent got back. A long output is cut. */
    output: z.string(),
    type: z.literal('tool_ended'),
  }),
  /** A message of the developer. It comes only in the history, because a screen knows what it sends. */
  z.strictObject({ text: z.string(), type: z.literal('user_message') }),
  /** A short answer to a message that arrived while the agent worked. The work goes on. */
  z.strictObject({ message: z.string(), text: z.string(), type: z.literal('quick_answer') }),
  /** The agent has read a message that arrived while it worked. */
  z.strictObject({ message: z.string(), type: z.literal('message_read') }),
  /** The agent does not see the note. It stays until `side_note_closed`. */
  z.strictObject({ note: sideNote, type: z.literal('side_note') }),
  z.strictObject({ type: z.literal('side_note_closed') }),
  /** Which agents watch the work of the main agent, and why others do not. */
  z.strictObject({
    names: z.array(z.string()),
    problem: z.string(),
    type: z.literal('watchers'),
  }),
  /** What a watching agent told the main agent. A stop broke off the step that ran. */
  z.strictObject({
    isStop: z.boolean(),
    job: z.string(),
    text: z.string(),
    type: z.literal('watch_note'),
  }),
  /** How far the flow is. It takes the place of the one before. */
  z.strictObject({ flow, type: z.literal('flow') }),
  /** An agent of its own starts a job of the flow. `at` counts from 1. */
  z.strictObject({
    at: z.number(),
    count: z.number(),
    job: z.string(),
    /** More than 1 when a check sent the work back. */
    round: z.number(),
    type: z.literal('job_started'),
  }),
  /** How far a fleet is. It takes the place of the one before with the same start. */
  z.strictObject({ fleet, type: z.literal('fleet') }),
  /** What one agent of the fleet does now. */
  z.strictObject({ news: partNews, type: z.literal('part_news') }),
  /** What a check found. `notes` counts the smaller things in its report, which send nothing back. */
  z.strictObject({ notes: z.int(), problems: z.array(z.string()), type: z.literal('verdict') }),
  /** All choices that the agent made without the developer. They take the place of those before. */
  z.strictObject({ decisions: z.array(decision), type: z.literal('decisions') }),
  /** A check in a clean sandbox. It comes again with the same id when something about it is new. */
  z.strictObject({ check, type: z.literal('check') }),
  /** How full the memory of the model is. Null when the engine does not know it yet. */
  z.strictObject({ percent: z.number().nullable(), type: z.literal('context') }),
  /** How much of the subscription is used. A limit is missing when the provider does not name it. */
  z.strictObject({
    sessionPercent: z.number().optional(),
    type: z.literal('limits'),
    weekPercent: z.number().optional(),
  }),
  /** The conversation got long, so the model has only a short form of its old part from now on. */
  z.strictObject({ type: z.literal('shortened') }),
  z.strictObject({ attempt: z.number(), reason: z.string(), type: z.literal('retrying') }),
  /** The model that answers from now on. `reason` is empty when nothing went wrong. */
  z.strictObject({
    account: z.string().nullable(),
    name: z.string(),
    reason: z.string(),
    type: z.literal('model_used'),
  }),
  z.strictObject({
    outcome,
    reason: z.string().optional(),
    type: z.literal('turn_ended'),
    usage,
  }),
]);

/** Removes colours and control characters, so that a model or a file cannot control the terminal. */
export function clean(text: string): string {
  return Bun.stripANSI(text).replaceAll(/[^\P{Cc}\n\t]/gu, '');
}

export type FileQuestion = Readonly<z.infer<typeof fileQuestion>>;
export type SideNote = Readonly<z.infer<typeof sideNote>>;
export type Usage = Readonly<z.infer<typeof usage>>;
export type LeftoverState = z.infer<typeof leftoverState>;
export type Outcome = z.infer<typeof outcome>;
/** One thing that happened in a session. Every screen reads these, and nothing else. */
export type UdonEvent = Readonly<z.infer<typeof udonEvent>>;

const REASONS = {
  deleted: 'one side deleted it, and the other changed it',
  'in-the-way': 'the agent made it, and you keep this place private',
  'link-outside': 'the agent made a link that leads out of the project',
  'old-text': 'a save looks as if it started from an old text',
  'same-lines': 'you and the agent changed the same lines',
} as const satisfies Record<FileQuestion['kind'], string>;

const FAILURE_LINES = 8;

const LEFTOVERS = {
  gone: 'Lost the result of a command',
  server: 'Stopped what ran in the background when you left',
  stopped: 'Stopped a command that was still running',
} as const satisfies Record<LeftoverState, string>;

/** Says for a person what became of a command. The command itself comes after it. */
export function describeLeftover(state: LeftoverState): string {
  return LEFTOVERS[state];
}

/** Says for a person how far the sandbox is. */
export function describeEnvironment({
  reason,
  seconds,
  state,
  title,
}: Extract<UdonEvent, { type: 'environment' }>): string {
  switch (state) {
    case 'starts': {
      return `Gets the sandbox ready: ${title}`;
    }
    case 'ready': {
      return `Ready after ${seconds} s: ${title}`;
    }
    case 'failed': {
      return `The sandbox is not ready. This failed: ${title}\n${reason.split('\n').slice(-FAILURE_LINES).join('\n')}`;
    }
  }
}

/** Says for a person what a check found. */
export function describeVerdict({
  notes,
  problems,
}: Extract<UdonEvent, { type: 'verdict' }>): string {
  const more = notes === 0 ? '' : `${notes} ${notes === 1 ? 'note' : 'notes'} in the report.`;
  return problems.length === 0
    ? `Found no problem. ${more}`.trimEnd()
    : ['Found problems:', ...problems.map((one) => `- ${one}`), more].join('\n').trimEnd();
}

/** Says for a person who watches the work. */
export function describeWatchers({
  names,
  problem,
}: Extract<UdonEvent, { type: 'watchers' }>): string {
  const watching = names.length === 0 ? [] : [`Watching the work: ${names.join(', ')}`];
  return [...watching, problem].filter((line) => line !== '').join('\n');
}

/** Says in lines for a person what they have to settle. */
export function describeWaiting({
  areCommitsApart,
  areCommitsUnsafe,
  questions,
}: Extract<UdonEvent, { type: 'files_waiting' }>): readonly string[] {
  return [
    ...questions.map(({ kind, path }) => `${path} waits for you: ${REASONS[kind]}.`),
    ...(areCommitsApart
      ? [
          'You and the agent made commits that do not fit. Merge refs/udon/agent in the folder of the session.',
        ]
      : []),
    ...(areCommitsUnsafe
      ? [
          'The commits of the agent hold a private file or a link out of the project. They wait at refs/udon/agent. Ask the agent to write its commits again without it.',
        ]
      : []),
  ];
}

/** Reads a note that somebody kept as text. Gives nothing when it is not one. */
export function readSideNote(text: string): SideNote | undefined {
  try {
    return sideNote.safeParse(JSON.parse(text)).data;
  } catch {
    return undefined;
  }
}

/** Turns an event into one line of the `--json` stream. */
export function encodeEvent(event: UdonEvent): string {
  return `${JSON.stringify(event)}\n`;
}

/** Reads one line of the `--json` stream. Throws when it is not an event that this version knows. */
export function decodeEvent(line: string): UdonEvent {
  return udonEvent.parse(JSON.parse(line));
}
