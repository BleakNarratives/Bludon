import type { Check } from '@udon/events';

import type { Item } from './items.ts';

/**
 * Brings the card of a check up to date, or adds one. `last` is the place of the last thing before
 * the messages that wait.
 */
export function showCheck(items: Item[], check: Check, last: number): void {
  const index = items.findIndex((item) => item.kind === 'check' && item.check.id === check.id);
  const item = { check, kind: 'check' } as const;
  if (index === -1) {
    items.splice(last + 1, 0, item);
  } else {
    items[index] = item;
  }
}
