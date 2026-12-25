import { clean } from '@udon/events';
import type { UdonEvent } from '@udon/events';

import { waits } from './items.ts';
import type { Item } from './items.ts';

/** The agent read a message that waits, or something else answered it at once. */
export function updateAside(
  items: Item[],
  event: Extract<UdonEvent, { type: 'message_read' | 'quick_answer' }>,
): void {
  const said = clean(event.message);
  const isSame = (item: Item): boolean => item.kind === 'message' && item.text === said;
  // The agent reads the oldest message first.
  const waiting = items.findIndex((item) => isSame(item) && waits(item));
  const index = waiting === -1 ? items.findLastIndex((item) => isSame(item)) : waiting;
  const item = items[index];
  if (item?.kind === 'message') {
    items[index] =
      event.type === 'message_read'
        ? { ...item, isWaiting: false }
        : { ...item, isAside: true, quickAnswer: clean(event.text) };
  }
}
