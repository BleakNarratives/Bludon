import { OWN_STOP } from '@udon/session';
import type { UdonSession } from '@udon/session';

export interface Closed {
  readonly isWorking: boolean;
  /** The developer stopped its work from the list. */
  readonly isOwnStop: boolean;
}

/** Stops the work of a session, and then all that belongs to it. */
export async function closeSession(
  opening: Promise<UdonSession> | undefined,
  { isOwnStop, isWorking }: Closed,
): Promise<void> {
  try {
    const session = await opening;
    if (isWorking) {
      await session?.abort();
    }
    if (isOwnStop) {
      session?.noteStop(OWN_STOP);
    }
    await session?.[Symbol.asyncDispose]();
  } catch {
    // It never opened.
  }
}
