import path from 'node:path';

import { SessionManager } from '@earendil-works/pi-coding-agent';
import type { AgentSession } from '@earendil-works/pi-coding-agent';
import { STREAM_VERSION } from '@udon/events';
import type { Outcome, UdonEvent } from '@udon/events';
import type { CommandRunner, ModelProvider } from '@udon/provider-api';
import { openRecord } from '@udon/workspace';
import type { JobRecord, SessionRow } from '@udon/workspace';

import { createCommandTool, describeLeftovers, stopLeftovers } from './commands.ts';
import { createFileTools } from './files.ts';
import { openHelpers } from './helpers.ts';
import { openPi } from './pi.ts';
import { toHistory, toUsage, translate } from './translate.ts';

const GO_ON = 'Udon was stopped and started again. Go on with the work from where you were.';

export interface OpenSessionOptions {
  /** The folder of the personal files, the plugins and the record. */
  readonly home: string;
  readonly repo: string;
  /** `<provider>/<model>`. A resumed session keeps its own model when this is missing. */
  readonly model?: string | undefined;
  readonly providers: readonly ModelProvider[];
  /** Where the commands of the agent run. */
  readonly runner: CommandRunner;
  /** The id of a session, or `latest` for the last one in this repository. */
  readonly resume?: string | undefined;
  readonly onEvent: (event: UdonEvent) => void;
}

export interface UdonSession extends AsyncDisposable {
  readonly id: string;
  /** Gives the agent a message and waits for the end of its turn. */
  readonly send: (message: string) => Promise<Outcome>;
  /**
   * Gives the agent a message while it works. It reads the message after the step that runs now.
   * A small model answers at once, with a `quick_answer` event.
   * Gives false when the turn is already over. Then use `send`.
   */
  readonly steer: (message: string) => boolean;
  /** Takes back the messages that the agent has not read, for example after a stop. */
  readonly takeUnread: () => readonly string[];
  /** The conversation before this session was opened again. */
  readonly history: readonly UdonEvent[];
  /** Tells the agent to go on after a stop. */
  readonly resume: () => Promise<Outcome>;
  /**
   * The most logical next message of the developer, from a small model. The conversation does not get it.
   * Gives nothing when there is no clear one, or when the developer was faster.
   */
  readonly suggest: () => Promise<string | undefined>;
  /** Stops the turn and its commands. */
  readonly abort: () => Promise<void>;
}

/** Opens a new session, or an earlier one. This is the only way into the engine for a screen. */
export async function openSession(options: OpenSessionOptions): Promise<UdonSession> {
  const { home, onEvent, runner } = options;
  await using resources = new AsyncDisposableStack();
  const record = resources.use(await openRecord(home));
  const { conversation, isNew, model, row } = findOrStartSession(record, options);
  resources.use(record.lockSession(row.id));
  const leftovers = await stopLeftovers(row.id, runner, record);

  const commandTool = createCommandTool({ record, repo: row.repo, runner, sessionId: row.id });
  const { providers } = options;
  const pi = await openPi({
    conversation,
    home,
    model,
    onEvent,
    providers,
    repo: row.repo,
    tools: [commandTool, ...createFileTools(row.repo)],
  });
  resources.defer(async () => {
    await pi.abort();
    pi.dispose();
  });

  onEvent({
    model,
    modelName: pi.model?.name ?? model,
    repo: row.repo,
    resumed: options.resume !== undefined,
    sessionId: row.id,
    type: 'session_opened',
    version: STREAM_VERSION,
  });
  for (const leftover of leftovers) {
    onEvent({ ...leftover, type: 'leftover_command' });
  }
  return createSession({
    isNew,
    notice: describeLeftovers(leftovers),
    onEvent,
    pi,
    record,
    resources: resources.move(),
    row,
  });
}

interface SessionParts {
  readonly pi: AgentSession;
  readonly record: JobRecord;
  readonly row: SessionRow;
  /** The record gets a new session with its first message, so it never holds an empty one. */
  readonly isNew: boolean;
  readonly onEvent: OpenSessionOptions['onEvent'];
  /** What the agent must know before its next message. Empty when there is nothing. */
  readonly notice: string;
  /** Everything that must close with the session. */
  readonly resources: AsyncDisposableStack;
}

function createSession({
  onEvent,
  pi,
  record,
  resources,
  row,
  ...parts
}: SessionParts): UdonSession {
  let { isNew, notice } = parts;
  let isWorking = false;
  const helpers = openHelpers(pi, onEvent);
  resources.defer(helpers.close);
  const history = toHistory(pi.messages);
  resources.defer(
    pi.subscribe((event) => {
      const translated = translate(event);
      if (translated !== undefined) {
        onEvent(translated);
      }
      if (event.type === 'message_end' && event.message.role === 'assistant') {
        onEvent({ percent: pi.getContextUsage()?.percent ?? null, type: 'context' });
      }
    }),
  );
  const send = async (message: string): Promise<Outcome> => {
    helpers.stopSuggesting();
    if (isNew) {
      record.addSession(row);
      isNew = false;
    }
    record.noteUse(row.id);
    const text = notice + message;
    notice = '';
    isWorking = true;
    const { outcome, reason } = await runTurn(pi, text);
    isWorking = false;
    onEvent({ outcome, reason, type: 'turn_ended', usage: toUsage(pi.getSessionStats()) });
    return outcome;
  };
  return {
    abort: async () => pi.abort(),
    history,
    id: row.id,
    resume: async () => send(GO_ON),
    send,
    steer: (message) => {
      if (!isWorking || !pi.isStreaming) {
        return false;
      }
      helpers.deliver(message);
      return true;
    },
    suggest: helpers.suggest,
    takeUnread: helpers.takeUnread,
    [Symbol.asyncDispose]: async () => resources.disposeAsync(),
  };
}

export interface EarlierSession {
  readonly id: string;
  /** The first message of the developer. */
  readonly title: string;
  readonly usedAt: Date;
}

/** The earlier sessions of a repository, the last one first. */
export async function listSessions(home: string, repo: string): Promise<readonly EarlierSession[]> {
  const sessions = await SessionManager.list(repo, findTranscripts(home));
  return sessions.map(({ firstMessage, id, modified }) => ({
    id,
    title: firstMessage,
    usedAt: modified,
  }));
}

function findTranscripts(home: string): string {
  return path.join(home, 'state', 'transcripts');
}

interface FoundSession {
  readonly row: SessionRow;
  readonly model: string;
  readonly conversation: SessionManager;
  readonly isNew: boolean;
}

function findOrStartSession(record: JobRecord, options: OpenSessionOptions): FoundSession {
  const folder = findTranscripts(options.home);
  if (options.resume !== undefined) {
    const row = findEarlier(record, options.repo, options.resume);
    const conversation = SessionManager.open(row.transcript, folder, row.repo);
    return { conversation, isNew: false, model: options.model ?? row.model, row };
  }
  const { model, repo } = options;
  if (model === undefined) {
    throw new Error('Name a model with --model <provider>/<model>.');
  }
  const conversation = SessionManager.create(repo, folder);
  const transcript = conversation.getSessionFile();
  if (transcript === undefined) {
    throw new Error('Pi gave no file for the conversation.');
  }
  const row = { id: conversation.getSessionId(), model, repo, transcript };
  return { conversation, isNew: true, model, row };
}

function findEarlier(record: JobRecord, repo: string, wanted: string): SessionRow {
  if (wanted === 'latest') {
    const latest = record.latestSession(repo);
    if (latest === null) {
      throw new Error(`There is no session for ${repo}.`);
    }
    return latest;
  }
  const row = record.findSession(wanted);
  if (row === null) {
    throw new Error(`There is no session ${wanted}.`);
  }
  return row;
}

interface TurnResult {
  readonly outcome: Outcome;
  readonly reason?: string | undefined;
}

async function runTurn(pi: AgentSession, text: string): Promise<TurnResult> {
  try {
    await pi.prompt(text, { expandPromptTemplates: false });
  } catch (error) {
    return { outcome: 'failed', reason: error instanceof Error ? error.message : String(error) };
  }
  const answer = pi.messages.findLast((message) => message.role === 'assistant');
  switch (answer?.stopReason) {
    case 'stop': {
      return { outcome: 'done' };
    }
    case 'aborted': {
      return { outcome: 'aborted' };
    }
    default: {
      const reason = answer?.errorMessage ?? 'The model stopped before the end of its answer.';
      return { outcome: 'failed', reason };
    }
  }
}
