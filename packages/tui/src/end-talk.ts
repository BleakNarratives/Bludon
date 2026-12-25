import { setTimeout as wait } from 'node:timers/promises';

import type { Talk } from './talk.ts';

const GOODBYE_MS = 1000;

/** `goes on` lets the agent finish its work without a screen. So does `next`, which opens another session. */
export type Ending = 'ends' | 'goes on' | { readonly next: string };

/** What the developer left behind. */
export interface LeftSession {
  /** Missing when nobody said anything. */
  readonly id: string | undefined;
  /** The agent works on without a screen. */
  readonly goesOn: boolean;
  /** The session that the developer wants to see now. */
  readonly next?: string;
}

export async function endTalk(talk: Talk, how: Ending): Promise<LeftSession> {
  if (talk.isStarting && (how === 'ends' || !talk.isWorking)) {
    // Nothing happened yet. The process of the session sees that the screen went, and closes.
    return { goesOn: false, id: talk.sessionId, ...(typeof how === 'object' && how) };
  }
  if (how === 'ends' || !talk.isWorking) {
    // A sandbox can need long to stop. The process of the session does that alone.
    await Promise.race([stopAndClose(talk), wait(GOODBYE_MS, undefined, { ref: false })]);
    return { goesOn: false, id: talk.sessionId, ...(typeof how === 'object' && how) };
  }
  const goesOn = await talk.leave();
  return { goesOn, id: talk.sessionId, ...(how !== 'goes on' && how) };
}

export async function stopAndClose(talk: Talk): Promise<void> {
  await talk.stop();
  await talk.close();
}
