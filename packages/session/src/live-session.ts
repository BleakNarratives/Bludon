import type { AgentSession } from '@earendil-works/pi-coding-agent';
import type { Outcome } from '@udon/events';
import type { JobRecord, SessionRow } from '@udon/workspace';

import { openHelpers } from './helpers.ts';
import type { OpenSessionOptions, UdonSession } from './options.ts';
import { toHistory, toUsage, translate } from './translate.ts';
import type { Workplace } from './workplace.ts';

const GO_ON = 'Udon was stopped and started again. Go on with the work from where you were.';

export interface SessionParts {
  readonly pi: AgentSession;
  readonly place: Workplace;
  readonly record: JobRecord;
  readonly row: SessionRow;
  /** The record gets a new session with its first message, so it never holds an empty one. */
  readonly isNew: boolean;
  readonly onEvent: OpenSessionOptions['onEvent'];
  readonly keepServers: () => void;
  /** What the agent must know before its next message. Empty when there is nothing. */
  readonly notice: string;
  /** Everything that must close with the session. */
  readonly resources: AsyncDisposableStack;
}

/** Makes the session that a screen uses from the parts that `openSession` opened. */
export function createSession({
  onEvent,
  pi,
  place,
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
  resources.defer(tellEvents(pi, onEvent));
  const send = async (message: string): Promise<Outcome> => {
    helpers.stopSuggesting();
    if (isNew) {
      record.addSession(row);
      place.keep();
      isNew = false;
    }
    record.noteUse(row.id);
    const text = notice + message;
    notice = '';
    record.forgetServers(row.id);
    isWorking = true;
    const { outcome, reason } = await runTurn(pi, text);
    isWorking = false;
    onEvent({ outcome, reason, type: 'turn_ended', usage: toUsage(pi.getSessionStats()) });
    return outcome;
  };
  return {
    ...createLimits(record, row.id),
    abort: async () => pi.abort(),
    closePort: async (port) => place.closePort?.(port),
    describePlace: async () => place.describe(),
    history,
    id: row.id,
    keepServers: parts.keepServers,
    leaveProject: place.leaveProject,
    openPort: async (port) => place.openPort?.(port),
    prepareDelivery: async () => place.prepareDelivery?.(),
    resume: async () => send(GO_ON),
    send,
    settleFile: async (file, choice) => {
      await place.settle?.(file, choice);
    },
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

/** What a session needs while it works without a screen. */
function createLimits(
  record: JobRecord,
  id: string,
): Pick<UdonSession, 'noteAway' | 'noteStop' | 'stopReason' | 'takeBackgroundPlace'> {
  if (record.findAway(id) === 'works' && record.findStop(id) === undefined) {
    record.noteStop(id, 'This session broke off in the middle of its work.');
  }
  record.noteAway(id, null);
  return {
    noteAway: (away) => {
      record.noteAway(id, away);
    },
    noteStop: (reason) => {
      record.noteStop(id, reason);
    },
    stopReason: record.findStop(id),
    takeBackgroundPlace: record.takeBackgroundPlace,
  };
}

/** Gives the function that stops it. */
function tellEvents(pi: AgentSession, onEvent: OpenSessionOptions['onEvent']): () => void {
  return pi.subscribe((event) => {
    const translated = translate(event);
    if (translated !== undefined) {
      onEvent(translated);
    }
    if (event.type === 'message_end' && event.message.role === 'assistant') {
      onEvent({ percent: pi.getContextUsage()?.percent ?? null, type: 'context' });
    }
  });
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
