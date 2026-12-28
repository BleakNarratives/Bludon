import type { UdonEvent } from '@udon/events';
import type { JobRecord, SessionRow } from '@udon/workspace';

import { readMessages } from './conversation.ts';
import { openHelpers } from './helpers.ts';
import type { Helpers } from './helpers.ts';
import { LiveWork } from './live-work.ts';
import type { OpenedAgent } from './open-agent.ts';
import type { OpenSessionOptions, UdonSession } from './options.ts';
import { runOwnCommand } from './own-command.ts';
import { toHistory, translate } from './translate.ts';
import type { Workplace } from './workplace.ts';

export interface SessionParts extends OpenedAgent {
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
export function createSession(parts: SessionParts): UdonSession {
  const { desk, memories, onEvent, pi, place, record, resources, row } = parts;
  let { isNew } = parts;
  const helpers = openHelpers(pi, { ...parts, cleanCheck: place.cleanCheck });
  resources.defer(helpers.close);
  resources.defer(async () => desk.close());
  resources.defer(tellEvents(pi, onEvent));
  const start = (): void => {
    if (isNew) {
      record.addSession(row);
      place.keep();
      isNew = false;
    }
    record.noteUse(row.id);
    record.forgetServers(row.id);
  };
  const work = new LiveWork({
    ...parts,
    helpers,
    id: row.id,
    onStart: start,
  });
  resources.defer(async () => work.close());
  return {
    ...createLimits(record, row.id),
    ...createPlaceCalls(place),
    ...createDeskCalls(desk, helpers),
    ...helpers.calls,
    ...work.calls,
    history: [
      ...toHistory(readMessages(pi.sessionManager)),
      // Else a session that goes on looks empty until the next answer.
      readContext(pi),
      ...helpers.history,
      ...desk.history,
      ...work.history,
    ],
    id: row.id,
    keepServers: parts.keepServers,
    runCommand: async (command) => {
      start();
      await runOwnCommand({ onEvent, pi, place, record, sessionId: row.id }, command);
    },
    send: async (message) => {
      memories.hear(message);
      return work.calls.send(message);
    },
    steer: (message) => {
      memories.hear(message);
      return work.calls.steer(message);
    },
    [Symbol.asyncDispose]: async () => resources.disposeAsync(),
  };
}

function createDeskCalls(
  { calls }: OpenedAgent['desk'],
  { noteChange }: Pick<Helpers, 'noteChange'>,
): OpenedAgent['desk']['calls'] {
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
  | 'closePort'
  | 'describePlace'
  | 'leaveProject'
  | 'listChanges'
  | 'openPort'
  | 'prepareDelivery'
  | 'settleFiles'
>;

/** What a screen can do with the place where the session works. */
function createPlaceCalls(place: Workplace): PlaceCalls {
  return {
    closePort: async (port) => place.closePort?.(port),
    describePlace: async () => place.describe(),
    leaveProject: place.leaveProject,
    listChanges: async () => place.listChanges?.(),
    openPort: async (port) => place.openPort?.(port),
    prepareDelivery: async () => place.prepareDelivery?.(),
    settleFiles: async (names, choice) => {
      await place.settle?.(names, choice);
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

/** How full the context is. */
function readContext(pi: OpenedAgent['pi']): UdonEvent {
  return { percent: pi.getContextUsage()?.percent ?? null, type: 'context' };
}

/** Gives the function that stops it. */
function tellEvents(pi: OpenedAgent['pi'], onEvent: OpenSessionOptions['onEvent']): () => void {
  return pi.subscribe((event) => {
    const translated = translate(event);
    if (translated !== undefined) {
      onEvent(translated);
    }
    if (event.type === 'message_end' && event.message.role === 'assistant') {
      onEvent(readContext(pi));
    }
  });
}
