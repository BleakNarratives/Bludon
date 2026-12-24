import { describeLeftover, describeWaiting } from '@udon/events';
import type { UdonEvent } from '@udon/events';

/** What the chat says in a line of its own, because neither the developer nor the agent said it. */
export type News = Extract<
  UdonEvent,
  {
    type:
      | 'environment'
      | 'files_waiting'
      | 'leftover_command'
      | 'retrying'
      | 'session_opened'
      | 'sync_failed';
  }
>;

/** Gives an empty text when there is nothing to say. */
export function describeNews(event: Exclude<News, { type: 'environment' }>): string {
  switch (event.type) {
    case 'files_waiting': {
      const way = event.questions.length > 0 ? ['Type /questions to answer.'] : [];
      return [...describeWaiting(event), ...way].join('\n');
    }
    case 'leftover_command': {
      return `${describeLeftover(event.state)}: ${event.command}`;
    }
    case 'retrying': {
      return `Trying again (${event.attempt}): ${event.reason}`;
    }
    case 'session_opened': {
      return event.isCopy
        ? `This session works in a copy of the project: ${event.folder}\nType /apply to bring its work to your project.`
        : '';
    }
    case 'sync_failed': {
      return `The files did not sync: ${event.reason}`;
    }
  }
}
