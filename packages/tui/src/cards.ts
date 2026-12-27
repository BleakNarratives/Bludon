import { clean } from '@udon/events';
import type { Fleet, UdonEvent } from '@udon/events';

import { showCheck } from './check-items.ts';
import { showDecisions } from './decision-items.ts';
import type { Item } from './items.ts';

/** Brings the cards in the chat up to date. `last` is the place of the last thing before the messages that wait. */
export function showCards(items: Item[], event: UdonEvent, last: number): void {
  if (event.type === 'check') {
    showCheck(items, event.check, last);
  }
  if (event.type === 'fleet') {
    showFleet(items, event.fleet, last);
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

/** One card for each fleet. It stays where the fleet started, and comes to the end with the result. */
function showFleet(items: Item[], fleet: Fleet, last: number): void {
  const card = { fleet, kind: 'fleet' } as const;
  const index = items.findLastIndex(
    (item) => item.kind === 'fleet' && item.fleet.startedAt === fleet.startedAt,
  );
  const old = items[index];
  if (old?.kind !== 'fleet') {
    items.splice(last + 1, 0, card);
  } else if (old.fleet.endedAt === null && fleet.endedAt !== null) {
    items.splice(index, 1);
    items.splice(last, 0, card);
  } else {
    items[index] = card;
  }
}
