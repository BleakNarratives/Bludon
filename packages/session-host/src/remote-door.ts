import type { RpcStub } from 'capnweb';

import type { Door } from './door.ts';
import type { DoorCalls } from './hosted-session.ts';
import type { LastingSession } from './lasting-session.ts';

type Ask = LastingSession<unknown, RpcStub<Door>>['ask'];

/**
 * The calls of a door over a connection that can break. A call that would do something twice gets
 * an id, so that it happens once.
 */
export function createRemoteDoor(ask: Ask): DoorCalls {
  const once = async <Answer>(
    work: (door: RpcStub<Door>, callId: string) => PromiseLike<Answer>,
  ): Promise<Answer> => {
    const callId = crypto.randomUUID();
    return ask((door) => work(door, callId));
  };
  return {
    abort: async () => ask(async (door) => door.abort()),
    changeDecision: async (id, way) =>
      once(async (door, call) => door.changeDecision(id, way, call)),
    changeModel: async (model) => once(async (door, call) => door.changeModel(model, call)),
    check: async (order) => ask(async (door) => door.check(order)),
    closePort: noPort,
    describePlace: async () => ask(async (door) => door.describePlace()),
    keepDecisions: async (ids) => ask(async (door) => door.keepDecisions(ids)),
    listChanges: async () => ask(async (door) => door.listChanges()),
    openPort: noPort,
    prepareDelivery: async () => ask(async (door) => door.prepareDelivery()),
    readSideNote: async () => ask(async (door) => door.readSideNote()),
    runCommand: async (command) => once(async (door, call) => door.runCommand(command, call)),
    runFlow: async (order) => once(async (door, call) => door.runFlow(order, call)),
    send: async (message) => once(async (door, call) => door.send(message, call)),
    setMode: async (mode) => ask(async (door) => door.setMode(mode)),
    settleFiles: async (names, choice) => ask(async (door) => door.settleFiles(names, choice)),
    steer: async (message) => once(async (door, call) => door.steer(message, call)),
    stopDecision: async () => ask(async (door) => door.stopDecision()),
    stopPart: async (name) => ask(async (door) => door.stopPart(name)),
    suggest: async () => ask(async (door) => door.suggest()),
    takeUnread: async () => once(async (door, call) => door.takeUnread(call)),
    tellPart: async (name, message) =>
      once(async (door, call) => door.tellPart(name, message, call)),
    waitForTurn: async () => ask(async (door) => door.waitForTurn()),
  };
}

/** Another computer cannot reach a port that opens for the server itself. */
async function noPort(): Promise<undefined> {
  await Promise.resolve();
}
