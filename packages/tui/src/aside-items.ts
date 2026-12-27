import { clean } from '@udon/events';
import type { UdonEvent } from '@udon/events';

import { waits } from './items.ts';
import type { Item } from './items.ts';

/** The agent read a message that waits, or something else answered it at once. Gives false when it is not here. */
export function updateAside(
  items: Item[],
  event: Extract<UdonEvent, { type: 'message_read' | 'quick_answer' }>,
): boolean {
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
  return item !== undefined;
}

/** A message that nobody has read starts the next turn, so it is no aside without an answer. */
export function endAsides(items: Item[]): void {
  for (const [index, item] of items.entries()) {
    if (item.kind === 'message' && item.isWaiting) {
      items[index] = { ...item, isAside: item.quickAnswer !== undefined, isWaiting: false };
    }
  }
}

/** The answer has all its words. */
export function endText(items: Item[]): void {
  const index = items.findLastIndex((item) => item.kind === 'answer');
  const item = items[index];
  if (item?.kind === 'answer') {
    items[index] = { ...item, isComplete: true };
  }
}
