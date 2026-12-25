import type { Outcome } from '@udon/events';
import type { UdonSession } from '@udon/session';

/** What the session did when it left the folder of the developer. */
export interface BrokenOff {
  readonly isInFlow: boolean;
  /** Messages that no agent has read. */
  readonly unread: readonly string[];
}

export async function breakOff(session: UdonSession): Promise<BrokenOff> {
  const broken = { isInFlow: session.isInFlow(), unread: session.takeUnread() };
  await session.abort();
  return broken;
}

/** Goes on with the same work in the copy. The notice tells the agent where it is now. */
export async function goOnInCopy(
  session: UdonSession,
  notice: string,
  { isInFlow, unread }: BrokenOff,
): Promise<Outcome> {
  if (!isInFlow) {
    return session.send([notice, ...unread].join('\n\n'));
  }
  const said = unread.join('\n\n');
  return session.runFlow({ kind: 'go-on', notice, ...(said !== '' && { said }) });
}

export function describeNoCopy(problem: string): string {
  return `This session could not get a copy of the project, so Udon stopped it. ${problem}`;
}
