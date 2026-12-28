import type { Mode, Outcome } from '@udon/events';
import type { UdonSession } from '@udon/session';

import type { HostedDelivery, HostedFile, OpenedSession } from './protocol.ts';

export interface HostedSession
  extends
    OpenedSession,
    Pick<
      UdonSession,
      | 'abort'
      | 'changeDecision'
      | 'check'
      | 'closePort'
      | 'describePlace'
      | 'openPort'
      | 'runCommand'
      | 'runFlow'
      | 'send'
      | 'settleFiles'
      | 'stopPart'
      | 'suggest'
    > {
  /** What the agents may do without the developer from now on. */
  readonly setMode: (mode: Mode) => Promise<void>;
  readonly tellPart: (name: string, message: string) => Promise<boolean>;
  readonly keepDecisions: (ids: readonly string[]) => Promise<void>;
  /** Goes on with another model. The servers of the agent go on too. */
  readonly changeModel: (model: string) => Promise<void>;
  readonly stopDecision: () => Promise<void>;
  readonly listChanges: () => Promise<readonly HostedFile[] | undefined>;
  readonly prepareDelivery: () => Promise<HostedDelivery | undefined>;
  readonly readSideNote: () => Promise<void>;
  readonly steer: (message: string) => Promise<boolean>;
  readonly takeUnread: () => Promise<readonly string[]>;
  readonly waitForTurn: () => Promise<Outcome>;
  /** Settles when the process of the session has gone. */
  readonly ended: Promise<unknown>;
  /** Leaves the session. It goes on while the agent works, and then it closes. Gives true when it goes on. */
  readonly leave: () => Promise<boolean>;
  /** Sends a message and leaves at once. */
  readonly sendAway: (message: string) => Promise<void>;
  /** Stops the work and closes the session. */
  readonly close: () => Promise<void>;
}

type SessionCalls = Omit<
  HostedSession,
  keyof OpenedSession | 'close' | 'ended' | 'leave' | 'sendAway'
>;

/** The calls of a door, on this computer or on another one. */
export type DoorCalls = {
  readonly [Name in keyof SessionCalls]: (
    ...given: Parameters<SessionCalls[Name]>
  ) => PromiseLike<Awaited<ReturnType<SessionCalls[Name]>>>;
};

/** What a screen can ask of a session that is open. */
export function createCalls(door: DoorCalls): SessionCalls {
  return {
    abort: async () => {
      await askWhenThere(door.abort());
    },
    changeDecision: async (id, way) => door.changeDecision(id, way),
    changeModel: async (model) => door.changeModel(model),
    check: async (order) => door.check(order),
    closePort: async (port) => door.closePort(port),
    describePlace: async () => door.describePlace(),
    keepDecisions: async (ids) => {
      await askWhenThere(door.keepDecisions(ids));
    },
    listChanges: async () => door.listChanges(),
    openPort: async (port) => door.openPort(port),
    prepareDelivery: async () => door.prepareDelivery(),
    readSideNote: async () => {
      await askWhenThere(door.readSideNote());
    },
    runCommand: async (command) => door.runCommand(command),
    runFlow: async (order) => door.runFlow(order),
    send: async (message) => door.send(message),
    setMode: async (mode) => {
      await askWhenThere(door.setMode(mode));
    },
    settleFiles: async (names, choice) => door.settleFiles(names, choice),
    steer: async (message) => door.steer(message),
    stopDecision: async () => {
      await askWhenThere(door.stopDecision());
    },
    stopPart: async (name) => door.stopPart(name),
    suggest: async () => askWhenThere(door.suggest()),
    takeUnread: async () => (await askWhenThere(door.takeUnread())) ?? [],
    tellPart: async (name, message) => door.tellPart(name, message),
    waitForTurn: async () => door.waitForTurn(),
  };
}

/** A process that has gone does nothing any more, and that is what these calls want to know. */
export async function askWhenThere<Answer>(
  asked: PromiseLike<Answer>,
): Promise<Answer | undefined> {
  try {
    return await asked;
  } catch {
    return undefined;
  }
}
