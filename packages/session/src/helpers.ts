import type { AgentSession } from '@earendil-works/pi-coding-agent';
import type { Outcome, UdonEvent } from '@udon/events';
import type { JobRecord } from '@udon/workspace';

import { Checks } from './checks.ts';
import { createSuggester } from './next-prompt.ts';
import type { Suggester } from './next-prompt.ts';
import type { UdonSession } from './options.ts';
import { openMailbox } from './quick-answer.ts';
import type { Mailbox } from './quick-answer.ts';
import { Watcher } from './watcher.ts';
import type { WatcherOptions } from './watcher.ts';

export interface HelpersOptions
  extends
    Omit<WatcherOptions, 'isOn' | 'record'>,
    Pick<ConstructorParameters<typeof Checks>[0], 'cleanCheck'> {
  readonly hasChecks: boolean;
  readonly hasSideNotes: boolean;
  readonly record: JobRecord;
}

export interface Helpers extends Pick<Mailbox, 'deliver'> {
  /** What a screen can ask them. */
  readonly calls: Pick<Mailbox, 'takeUnread'> &
    Pick<Suggester, 'suggest'> &
    Pick<UdonSession, 'check' | 'readSideNote' | 'waitForCheck'>;
  /** The developer sent a message. Gives what the agent has to hear before it. */
  readonly startTurn: () => string;
  readonly endTurn: (outcome: Outcome) => void;
  /** Something changed the files outside of a turn. */
  readonly noteChange: () => void;
  /** What still waits for the developer from the last time. */
  readonly history: readonly UdonEvent[];
  readonly close: () => Promise<void>;
}

/** The small agents that help the developer while the main agent does the work. */
export function openHelpers(
  pi: AgentSession,
  { cleanCheck, hasChecks, hasSideNotes, ...options }: HelpersOptions,
): Helpers {
  const { stop, suggest } = createSuggester(pi);
  const { close, deliver, takeUnread } = openMailbox(pi, options.onEvent);
  const watcher = new Watcher(pi, { ...options, isOn: hasSideNotes });
  const checks = new Checks({ ...options, cleanCheck, isOn: hasChecks });
  return {
    calls: {
      check: async (order) => checks.order(order),
      readSideNote: watcher.read,
      suggest,
      takeUnread,
      waitForCheck: async () => checks.wait(),
    },
    close: async () => {
      stop();
      close();
      watcher.stop();
      await checks.close();
    },
    deliver,
    endTurn: (outcome) => {
      watcher.endTurn(outcome);
      if (outcome === 'done') {
        checks.follow();
      }
    },
    history: [...checks.history, ...watcher.history],
    noteChange: () => {
      checks.follow();
    },
    startTurn: () => {
      stop();
      watcher.startTurn();
      return checks.startTurn();
    },
  };
}
