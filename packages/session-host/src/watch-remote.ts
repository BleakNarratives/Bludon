import type { Outcome, UdonEvent } from '@udon/events';
import { RpcTarget } from 'capnweb';

import type { createCalls, HostedSession } from './hosted-session.ts';
import { LastingSession } from './lasting-session.ts';
import type { News, NewsEvents } from './news.ts';
import type { Mark } from './protocol.ts';
import type { ServerLink } from './server-link.ts';

const FOR_DEVELOPER = 'Only the developer can do this.';

/** The news for a guest. It has no questions. */
class GuestLink extends RpcTarget {
  readonly #news: News;

  public constructor(news: News) {
    super();
    this.#news = news;
  }

  public onEvents(events: readonly UdonEvent[], mark: Mark): void {
    this.#news.take(events, mark);
  }
}

interface WorkWatch {
  readonly findEnd: () => Promise<Outcome>;
  /** `isAll` is for the whole story. Without a word about the work, nobody works. */
  readonly follow: (events: readonly UdonEvent[], isAll?: boolean) => void;
}

/** Knows from the news when the work ends. */
function createWorkWatch(): WorkWatch {
  let end: PromiseWithResolvers<Outcome> | undefined;
  return {
    findEnd: async () => end?.promise ?? 'done',
    follow: (events, isAll = false) => {
      const last = events.findLast((event) => event.type === 'present');
      if (last?.isWorking === true) {
        end ??= Promise.withResolvers();
      } else if (last !== undefined || isAll) {
        // A guest has nothing to do after it, so it does not matter how it ended.
        end?.resolve('aborted');
        end = undefined;
      }
    },
  };
}

/** A guest has the screen of a session, and not its rights. The server checks them again. */
export async function watchRemote<Desk>(
  server: ServerLink<Desk>,
  sessionId: string,
  events: NewsEvents,
): Promise<HostedSession> {
  const work = createWorkWatch();
  const session = new LastingSession<Desk, undefined>({
    events: {
      ...events,
      onBack: (missed, startsOver) => {
        events.onBack(missed, startsOver);
        work.follow(missed, startsOver);
      },
      onEvent: (event) => {
        events.onEvent(event);
        work.follow([event]);
      },
    },
    server,
    visit: async ({ gate }, news, seen) => {
      const { ended, opened } = await gate.watch(sessionId, new GuestLink(news), seen);
      return { door: undefined, ended: async () => ended(), opened };
    },
    waitsForNext: true,
  });
  const opened = await session.opened();
  const calls = createGuestCalls(async (message) => {
    const callId = crypto.randomUUID();
    await server.ask(async ({ gate }) => gate.say(sessionId, message, callId));
    return 'done';
  });
  const leave = async (): Promise<boolean> => session.leave(stay);
  return {
    ...calls,
    ...opened,
    close: async () => {
      await leave();
    },
    ended: session.ended,
    leave,
    sendAway: refuse,
    waitForTurn: work.findEnd,
  };
}

function createGuestCalls(send: HostedSession['send']): ReturnType<typeof createCalls> {
  return {
    // Esc only stops the work of the developer.
    abort: ignore,
    changeDecision: refuse,
    changeModel: refuse,
    check: refuse,
    closePort: refuse,
    describePlace: refuse,
    keepDecisions: refuse,
    listChanges: refuse,
    openPort: refuse,
    prepareDelivery: refuse,
    readSideNote: ignore,
    runCommand: refuse,
    runFlow: refuse,
    send,
    setMode: ignore,
    settleFiles: refuse,
    steer: async (message) => {
      await send(message);
      return true;
    },
    stopDecision: refuse,
    stopPart: refuse,
    suggest: nothing,
    takeUnread: async () => {
      await ignore();
      return [];
    },
    tellPart: refuse,
    waitForTurn: refuse,
  };
}

async function refuse(): Promise<never> {
  await ignore();
  throw new Error(FOR_DEVELOPER);
}

async function ignore(): Promise<void> {
  await Promise.resolve();
}

async function nothing(): Promise<undefined> {
  await ignore();
}

/** The session does not need to know that a guest goes. */
async function stay(): Promise<boolean> {
  await ignore();
  return true;
}
