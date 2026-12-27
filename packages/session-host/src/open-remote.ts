import { WorkLeftError } from '@udon/events';
import type { UdonEvent } from '@udon/events';
import type { RpcStub } from 'capnweb';

import type { Door } from './door.ts';
import { createCalls } from './hosted-session.ts';
import type { HostedSession } from './hosted-session.ts';
import { LastingSession } from './lasting-session.ts';
import type { News, NewsEvents } from './news.ts';
import type { Mark, WantedSession } from './protocol.ts';
import { createRemoteDoor } from './remote-door.ts';
import { Screen } from './screen.ts';
import type { ScreenDialogs } from './screen.ts';
import type { ServerLink } from './server-link.ts';

export interface RemoteOptions extends ScreenDialogs {
  readonly onServer: Omit<NewsEvents, 'onEvent'>;
  readonly folder: string;
  readonly sessionId: string;
  readonly wanted: WantedSession;
}

/** The screen of the developer, with the count of the events. */
class RemoteScreen extends Screen {
  readonly #news: News;

  public constructor(dialogs: ScreenDialogs, news: News) {
    super(dialogs);
    this.#news = news;
  }

  public override onEvents(events: readonly UdonEvent[], mark?: Mark): void {
    if (mark !== undefined) {
      this.#news.take(events, mark);
    }
  }
}

/** Opens a session on a server for the developer. */
export async function openRemote<Desk>(
  server: ServerLink<Desk>,
  { folder, onServer, sessionId, wanted, ...dialogs }: RemoteOptions,
): Promise<HostedSession> {
  const seat = crypto.randomUUID();
  let screen: RemoteScreen | undefined;
  const session = new LastingSession<Desk, RpcStub<Door>>({
    events: {
      ...onServer,
      onEvent: dialogs.onEvent,
      onLost: () => {
        screen?.takeBackAll();
        onServer.onLost();
      },
    },
    server,
    visit: async ({ gate }, news, seen) => {
      screen = new RemoteScreen(dialogs, news);
      const visit = await gate.open(
        {
          folder,
          seat: { id: seat, seen },
          sessionId,
          // A move happens once, and not again after a broken connection.
          wanted: seen === undefined ? wanted : { ...wanted, moveTo: undefined },
        },
        screen,
      );
      if ('workLeft' in visit) {
        throw new WorkLeftError(visit.workLeft);
      }
      const { door, ended, opened } = visit;
      return { door: door.dup(), ended: async () => ended(), opened };
    },
    waitsForNext: false,
  });
  const opened = await session.opened();
  return {
    ...createCalls(createRemoteDoor(async (work) => session.ask(work))),
    ...opened,
    close: async () => {
      await session.leave(async (door) => {
        await door.close();
        return false;
      });
    },
    ended: session.ended,
    leave: async () => session.leave(async (door) => door.leave()),
    sendAway: async (message) => {
      const callId = crypto.randomUUID();
      await session.ask(async (door) => door.sendAway(message, callId));
      await session.leave(async (door) => door.leave());
    },
  };
}
