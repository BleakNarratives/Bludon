import { describeWaiting } from '@udon/events';
import type { UdonEvent } from '@udon/events';

/** What the chat says in a line of its own, because neither the developer nor the agent said it. */
export type News = Extract<
  UdonEvent,
  { type: 'files_waiting' | 'leftover_command' | 'retrying' | 'session_opened' | 'sync_failed' }
>;

/** Gives an empty text when there is nothing to say. */
export function describeNews(event: News): string {
  switch (event.type) {
    case 'files_waiting': {
      const way = event.questions.length > 0 ? ['Type /questions to answer.'] : [];
      return [...describeWaiting(event), ...way].join('\n');
    }
    case 'leftover_command': {
      const what =
        event.state === 'stopped'
          ? 'Stopped a command that was still running'
          : 'Lost the result of a command';
      return `${what}: ${event.command}`;
    }
    case 'retrying': {
      return `Trying again (${event.attempt}): ${event.reason}`;
    }
    case 'session_opened': {
      return event.folder === event.repo
        ? ''
        : `Udon works in a copy of the project: ${event.folder}`;
    }
    case 'sync_failed': {
      return `The files did not sync: ${event.reason}`;
    }
  }
}
