import { AgentsPanel } from './agents-panel.ts';
import type { EarlierSession } from './backend.ts';
import type { CommandHost } from './command-host.ts';
import { namePlace } from './labels.ts';
import { rename } from './session-name.ts';
import { SessionsPanel } from './sessions-panel.ts';
import { describeAge } from './when.ts';

/** What stands in the place of the time. */
const STATES: Partial<Record<EarlierSession['state'], string>> = {
  asks: 'needs you',
  elsewhere: 'open elsewhere',
  halted: 'stopped',
  ready: 'ready',
  stopped: 'needs you',
  waits: 'waits',
  works: 'works now',
};

/** Opens the earlier sessions of the project, with what was said in the chosen one. */
function openSessions(host: CommandHost): void {
  const own = host.talk.sessionId;
  const panel = new SessionsPanel(host, {
    createRows: (sessions) => {
      const now = new Date();
      return sessions.map((session) => {
        const { group, time } = describeAge(session.usedAt, now);
        const state = session.id === own ? 'this one' : (STATES[session.state] ?? time);
        return { group, hint: `${namePlace(session)}   ${state}`, session };
      });
    },
    empty: 'Nothing here',
    onOpen: ({ id, state }, tell) => {
      if (id !== own && state === 'elsewhere') {
        tell('Another Udon has this session open');
        return;
      }
      host.close();
      if (id !== own) {
        void host.startSession(id);
      }
    },
    read: host.backend.listSessions,
    title: 'Sessions of this folder',
  });
  host.open(panel);
  void panel.refresh();
}

/** `news` is what the developer has to know about their answer. */
function openAgents(host: CommandHost, news: string): void {
  const panel = new AgentsPanel(host, {
    news,
    onAnswered: (next) => {
      openAgents(host, next);
    },
  });
  host.open(panel);
  void panel.refresh();
}

function openSessionList(command: 'agents' | 'sessions', host: CommandHost): void {
  if (command === 'agents') {
    openAgents(host, '');
  } else {
    openSessions(host);
  }
}

/** The commands for the sessions. `rest` is a new name. */
export function useSessions(
  command: 'agents' | 'rename' | 'sessions',
  host: CommandHost,
  rest: string | undefined,
): void {
  if (command === 'rename') {
    void rename(host, rest);
  } else {
    openSessionList(command, host);
  }
}
