import type { AgentSession } from '@earendil-works/pi-coding-agent';
import type { Outcome } from '@udon/events';
import type { JobRecord, SessionRow } from '@udon/workspace';

import type { Crew } from './crew.ts';
import type { DecisionDesk } from './decision-desk.ts';
import { openHelpers } from './helpers.ts';
import type { Helpers } from './helpers.ts';
import type { OpenSessionOptions, UdonSession } from './options.ts';
import { toHistory, toUsage, translate } from './translate.ts';
import type { Workplace } from './workplace.ts';

const GO_ON = 'Udon was stopped and started again. Go on with the work from where you were.';

export interface SessionParts {
  /** The agents that watch the main agent. */
  readonly crew: Crew;
  readonly desk: DecisionDesk;
  readonly pi: AgentSession;
  readonly place: Workplace;
  readonly record: JobRecord;
  readonly row: SessionRow;
  /** The record gets a new session with its first message, so it never holds an empty one. */
  readonly isNew: boolean;
  readonly hasChecks: boolean;
  readonly hasSideNotes: boolean;
  readonly onEvent: OpenSessionOptions['onEvent'];
  readonly keepServers: () => void;
  /** What the agent must know before its next message. Empty when there is nothing. */
  readonly notice: string;
  /** Everything that must close with the session. */
  readonly resources: AsyncDisposableStack;
}

/** Makes the session that a screen uses from the parts that `openSession` opened. */
export function createSession({
  crew,
  desk,
  hasChecks,
  hasSideNotes,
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
  const beside = { cleanCheck: place.cleanCheck, hasChecks, hasSideNotes, onEvent, record, row };
  const helpers = openHelpers(pi, beside);
  resources.defer(helpers.close);
  resources.defer(async () => desk.close());
  resources.defer(tellEvents(pi, onEvent));
  const send = async (message: string): Promise<Outcome> => {
    if (isNew) {
      record.addSession(row);
      place.keep();
      isNew = false;
    }
    noteTurn(record, row.id);
    const notes = notice + desk.startTurn() + helpers.startTurn();
    notice = '';
    isWorking = true;
    const { outcome, reason } = await crew.run(message, notes);
    isWorking = false;
    desk.endTurn();
    onEvent({ outcome, reason, type: 'turn_ended', usage: toUsage(pi.getSessionStats()) });
    helpers.endTurn(outcome);
    return outcome;
  };
  return {
    ...createLimits(record, row.id),
    ...createPlaceCalls(place),
    ...createDeskCalls(desk, helpers),
    ...helpers.calls,
    abort: crew.abort,
    history: [...toHistory(pi.messages), ...helpers.history, ...desk.history],
    id: row.id,
    keepServers: parts.keepServers,
    resume: async () => send(GO_ON),
    send,
    steer: (message) => {
      if (!isWorking || !pi.isStreaming) {
        crew.hurry();
        return false;
      }
      crew.expect(message);
      helpers.deliver(message);
      return true;
    },
    [Symbol.asyncDispose]: async () => resources.disposeAsync(),
  };
}

function noteTurn(record: JobRecord, id: string): void {
  record.noteUse(id);
  record.forgetServers(id);
}

function createDeskCalls(
  { calls }: DecisionDesk,
  { noteChange }: Pick<Helpers, 'noteChange'>,
): DecisionDesk['calls'] {
  return {
    ...calls,
    changeDecision: async (id, way) => {
      await calls.changeDecision(id, way);
      noteChange();
    },
  };
}

type PlaceCalls = Pick<
  UdonSession,
  'closePort' | 'describePlace' | 'leaveProject' | 'openPort' | 'prepareDelivery' | 'settleFile'
>;

/** What a screen can do with the place where the session works. */
function createPlaceCalls(place: Workplace): PlaceCalls {
  return {
    closePort: async (port) => place.closePort?.(port),
    describePlace: async () => place.describe(),
    leaveProject: place.leaveProject,
    openPort: async (port) => place.openPort?.(port),
    prepareDelivery: async () => place.prepareDelivery?.(),
    settleFile: async (file, choice) => {
      await place.settle?.(file, choice);
    },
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
