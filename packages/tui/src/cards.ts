import type { UdonEvent } from '@udon/events';

import { showCheck } from './check-items.ts';
import { showDecisions } from './decision-items.ts';
import type { Item } from './items.ts';

/** Brings the cards in the chat up to date. `last` is the place of the last thing before the messages that wait. */
export function showCards(items: Item[], event: UdonEvent, last: number): void {
  if (event.type === 'check') {
    showCheck(items, event.check, last);
  }
  if (event.type === 'decisions') {
    showDecisions(items, event.decisions, last);
  }
}
