import type { Check, Decision, SideNote, UdonEvent } from '@udon/events';

/** What the status labels show. A part is missing until somebody names it. */
export interface Facts {
  /** The session does not work in the folder of the developer. */
  readonly isCopy?: boolean;
  readonly model?: { readonly id: string; readonly name: string };
  /** Null when the session works in the folder of the developer. */
  readonly sandbox?: string | null;
  readonly contextPercent?: number;
  readonly sessionPercent?: number;
  readonly weekPercent?: number;
  /** The last check in a clean sandbox. */
  readonly check?: Check;
  /** What the agent decided without the developer. */
  readonly decisions?: readonly Decision[];
  /** What the developer may have missed, and has not opened yet. */
  readonly sideNote?: SideNote | undefined;
}

export function readFacts(
  event: Extract<
    UdonEvent,
    {
      type:
        | 'check'
        | 'context'
        | 'decisions'
        | 'limits'
        | 'session_opened'
        | 'side_note_closed'
        | 'side_note'
        | 'watch_note';
    }
  >,
): Facts {
  switch (event.type) {
    case 'session_opened': {
      return {
        isCopy: event.isCopy,
        model: { id: event.model, name: event.modelName },
        sandbox: event.sandbox,
      };
    }
    case 'check': {
      return { check: event.check };
    }
    case 'context': {
      return event.percent === null ? {} : { contextPercent: event.percent };
    }
    case 'decisions': {
      return { decisions: event.decisions };
    }
    case 'side_note': {
      return { sideNote: event.note };
    }
    case 'watch_note': {
      return {};
    }
    case 'side_note_closed': {
      return { sideNote: undefined };
    }
    case 'limits': {
      const { sessionPercent, weekPercent } = event;
      return {
        ...(sessionPercent !== undefined && { sessionPercent }),
        ...(weekPercent !== undefined && { weekPercent }),
      };
    }
  }
}
