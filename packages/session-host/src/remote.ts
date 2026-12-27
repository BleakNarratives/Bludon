import type { HostedSession } from './hosted-session.ts';
import type { NewsEvents } from './news.ts';
import { openRemote } from './open-remote.ts';
import type { RemoteOptions } from './open-remote.ts';
import type { Entered, SharedSession } from './remote-types.ts';
import { ServerLink } from './server-link.ts';
import type { Line } from './server-link.ts';
import { nameSsh, readPlace } from './ssh.ts';
import { watchRemote } from './watch-remote.ts';

/** An Udon on another computer, over SSH. */
export interface RemoteServer<Desk> {
  /** As the developer wrote it, without the folder. */
  readonly address: string;
  readonly entered: Entered;
  /** The folder that the developer named. Empty for the home folder there. */
  readonly folder: string;
  /** Asks what is not about one session. */
  readonly ask: <Answer>(
    work: (gate: Line<Desk>['gate']) => PromiseLike<Answer>,
  ) => Promise<Answer>;
  /** The same, but a lost connection is an error, because the call would do something twice. */
  readonly tryOnce: RemoteServer<Desk>['ask'];
  readonly open: (options: RemoteOptions) => Promise<HostedSession>;
  /** The sessions that a guest can see. */
  readonly listShared: () => Promise<readonly SharedSession[]>;
  readonly watch: (sessionId: string, events: NewsEvents) => Promise<HostedSession>;
  readonly close: () => void;
}

/** Connects to a server. SSH can ask for a password in the terminal, so no screen is open yet. */
export async function connectServer<Desk extends object>(
  text: string,
): Promise<RemoteServer<Desk>> {
  const place = readPlace(text);
  const server = new ServerLink<Desk>({ nameCommand: (isAgain) => nameSsh(place, isAgain) });
  const entered = await server.connect();
  return {
    address: place.address,
    ask: async (work) => server.ask(async ({ gate }) => work(gate)),
    close: () => {
      server.close();
    },
    entered,
    folder: place.folder,
    listShared: async () => server.ask(async ({ gate }) => gate.listSessions()),
    open: async (options) => openRemote(server, options),
    tryOnce: async (work) => server.tryOnce(async ({ gate }) => work(gate)),
    watch: async (sessionId, events) => watchRemote(server, sessionId, events),
  };
}
