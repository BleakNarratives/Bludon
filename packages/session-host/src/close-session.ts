import type { Outcome } from '@udon/events';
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

export interface OpenAgain {
  readonly before: Promise<UdonSession>;
  /** The turn that runs now. */
  readonly turn: Promise<Outcome> | undefined;
  /** Settles when the session does not open. Who asks it for something gets the reason. */
  readonly end: PromiseWithResolvers<boolean>;
  readonly open: (sessionId: string) => Promise<UdonSession>;
}

/** Closes a session and opens it again at once. Its servers and its machine go on. */
export function openAgain({ before, end, open, turn }: OpenAgain): {
  readonly closed: Promise<string>;
  readonly opening: Promise<UdonSession>;
} {
  const closed = closeForNext(before, turn);
  const opening = openAfter(closed, open);
  void endWithout(opening, end);
  return { closed, opening };
}

async function closeForNext(
  before: Promise<UdonSession>,
  turn: Promise<Outcome> | undefined,
): Promise<string> {
  const session = await before;
  session.keepServers();
  await closeSession(before, { isOwnStop: false, isWorking: turn !== undefined });
  // Else its end would come in the middle of the next one.
  await Promise.allSettled([turn]);
  return session.id;
}

async function openAfter(closed: Promise<string>, open: OpenAgain['open']): Promise<UdonSession> {
  return open(await closed);
}

async function endWithout(opening: Promise<unknown>, end: OpenAgain['end']): Promise<void> {
  try {
    await opening;
  } catch {
    end.resolve(true);
  }
}
