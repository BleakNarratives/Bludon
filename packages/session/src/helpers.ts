import type { AgentSession } from "@earendil-works/pi-coding-agent";
import type { UdonEvent } from "@udon/events";

import { createSuggester } from "./next-prompt.ts";
import type { Suggester } from "./next-prompt.ts";
import { openMailbox } from "./quick-answer.ts";
import type { Mailbox } from "./quick-answer.ts";

export interface Helpers
  extends Pick<Mailbox, "deliver" | "takeUnread">, Pick<Suggester, "suggest"> {
  readonly stopSuggesting: () => void;
  readonly close: () => void;
}

/** The small agents that help the developer while the main agent does the work. */
export function openHelpers(pi: AgentSession, onEvent: (event: UdonEvent) => void): Helpers {
  const { stop, suggest } = createSuggester(pi);
  const { close, deliver, takeUnread } = openMailbox(pi, onEvent);
  return {
    close: () => {
      stop();
      close();
    },
    deliver,
    stopSuggesting: stop,
    suggest,
    takeUnread,
  };
}
