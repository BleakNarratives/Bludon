import type { Decision } from '@udon/events';

import { findOpen } from './decision-words.ts';
import type { Item } from './items.ts';

/**
 * Brings the cards in the chat up to date, and adds one for the decisions that have none yet.
 * `last` is the place of the last thing before the messages that wait.
 */
export function showDecisions(items: Item[], decisions: readonly Decision[], last: number): void {
  const carded = new Set<string>();
  for (const [index, item] of items.entries()) {
    if (item.kind === 'decisions') {
      const next = item.decisions.map((one) => decisions.find(({ id }) => id === one.id) ?? one);
      for (const { id } of next) {
        carded.add(id);
      }
      if (!Bun.deepEquals(next, item.decisions)) {
        items[index] = { decisions: next, kind: 'decisions' };
      }
    }
  }
  const news = findOpen(decisions).filter(({ id }) => !carded.has(id));
  if (news.length === 0) {
    return;
  }
  const before = items[last];
  if (before?.kind === 'decisions') {
    // Udon found it a moment after the end of the turn.
    items[last] = { decisions: [...before.decisions, ...news], kind: 'decisions' };
  } else {
    items.splice(last + 1, 0, { decisions: news, kind: 'decisions' });
  }
}
