import type { AgentSession } from '@earendil-works/pi-coding-agent';
import type { Outcome, UdonEvent } from '@udon/events';

import { createSuggester } from './next-prompt.ts';
import type { Suggester } from './next-prompt.ts';
import { openMailbox } from './quick-answer.ts';
import type { Mailbox } from './quick-answer.ts';
import { Watcher } from './watcher.ts';
import type { WatcherOptions } from './watcher.ts';

export interface Helpers
  extends Pick<Mailbox, 'deliver' | 'takeUnread'>, Pick<Suggester, 'suggest'> {
  /** The developer sent a message. */
  readonly startTurn: () => void;
  readonly endTurn: (outcome: Outcome) => void;
  readonly readSideNote: () => void;
  /** What still waits for the developer from the last time. */
  readonly history: readonly UdonEvent[];
  readonly close: () => void;
}

/** The small agents that help the developer while the main agent does the work. */
export function openHelpers(pi: AgentSession, options: WatcherOptions): Helpers {
  const { stop, suggest } = createSuggester(pi);
  const { close, deliver, takeUnread } = openMailbox(pi, options.onEvent);
  const watcher = new Watcher(pi, options);
  return {
    close: () => {
      stop();
      close();
      watcher.stop();
    },
    deliver,
    endTurn: (outcome) => {
      watcher.endTurn(outcome);
    },
    history: watcher.history,
    readSideNote: watcher.read,
    startTurn: () => {
      stop();
      watcher.startTurn();
    },
    suggest,
    takeUnread,
  };
}
