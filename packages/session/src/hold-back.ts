import type { UdonEvent } from '@udon/events';

type Tell = (event: UdonEvent) => void;

/** The first event of a session must be `session_opened`. The files can have news before that. */
export function holdBack(tell: Tell): {
  readonly onEvent: Tell;
  readonly start: Tell;
} {
  let early: UdonEvent[] | undefined = [];
  return {
    onEvent: (event) => {
      if (early === undefined) {
        tell(event);
      } else {
        early.push(event);
      }
    },
    start: (first) => {
      const waiting = early ?? [];
      early = undefined;
      for (const event of [first, ...waiting]) {
        tell(event);
      }
    },
  };
}
