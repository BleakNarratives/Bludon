import { clean } from '@udon/events';
import type { Room, UdonEvent } from '@udon/events';

import { showCheck } from './check-items.ts';
import { showDecisions } from './decision-items.ts';
import type { Item } from './items.ts';

/** Brings the cards in the chat up to date. `last` is the place of the last thing before the messages that wait. */
export function showCards(items: Item[], event: UdonEvent, last: number): void {
  if (event.type === 'check') {
    showCheck(items, event.check, last);
  }
  if (event.type === 'room') {
    showRoom(items, event.room, last);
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

/** One card for each room. It stays where the room started, and comes to the end with the result. */
function showRoom(items: Item[], room: Room, last: number): void {
  const card = { kind: 'room', room } as const;
  const index = items.findLastIndex(
    (item) => item.kind === 'room' && item.room.startedAt === room.startedAt,
  );
  const old = items[index];
  if (old?.kind !== 'room') {
    items.splice(last + 1, 0, card);
  } else if (old.room.endedAt === null && room.endedAt !== null) {
    items.splice(index, 1);
    items.splice(last, 0, card);
  } else {
    items[index] = card;
  }
}
