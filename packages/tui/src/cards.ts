import { clean } from '@udon/events';
import type { UdonEvent } from '@udon/events';

import { showCheck } from './check-items.ts';
import { showDecisions } from './decision-items.ts';
import type { Item } from './items.ts';

/** Brings the cards in the chat up to date. `last` is the place of the last thing before the messages that wait. */
export function showCards(items: Item[], event: UdonEvent, last: number): void {
  if (event.type === 'check') {
    showCheck(items, event.check, last);
  }
  if (event.type === 'watch_note') {
    const { isStop, job, text } = event;
    const before = items[last];
    // The agent can be in the middle of a sentence, and the card must not cut it.
    const isInText = before?.kind === 'answer' && !before.isComplete;
    items.splice(isInText ? last : last + 1, 0, {
      isStop,
      job: clean(job),
      kind: 'watch',
      text: clean(text),
    });
  }
  if (event.type === 'decisions') {
    showDecisions(items, event.decisions, last);
  }
}
