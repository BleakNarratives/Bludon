import type { Outcome } from '@udon/events';
import type { UdonSession } from '@udon/session';

import type { Story } from './story.ts';

/** What the session did when it left the folder of the developer. */
interface BrokenOff {
  readonly isInFlow: boolean;
  /** Messages that no agent has read. */
  readonly unread: readonly string[];
}

export interface CopyWork {
  /** Opens the session again, in its copy. */
  readonly open: (sessionId: string) => Promise<UdonSession>;
  readonly story: Story;
  readonly waitForTurn: () => Promise<unknown>;
}

/** Breaks the work off, and gives the session in the copy with what it has to do there. */
export async function moveToCopy(
  session: UdonSession,
  copy: () => Promise<string>,
  { open, story, waitForTurn }: CopyWork,
): Promise<{ readonly next: UdonSession; readonly work: () => Promise<Outcome> }> {
  story.forgetWaiting();
  const broken = await breakOff(session);
  await waitForTurn();
  // The next message takes this back, so it stays only after a crash.
  session.noteStop('Udon stopped while it made a copy of the project for this session.');
  const notice = await copy();
  await session[Symbol.asyncDispose]();
  const next = await open(session.id);
  next.noteAway('works');
  for (const message of broken.unread) {
    story.say(message);
  }
  return { next, work: async () => goOnInCopy(next, notice, broken) };
}

async function breakOff(session: UdonSession): Promise<BrokenOff> {
  const broken = { isInFlow: session.isInFlow(), unread: session.takeUnread() };
  await session.abort();
  return broken;
}

/** Goes on with the same work in the copy. The notice tells the agent where it is now. */
async function goOnInCopy(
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

/** Tells the developer why the work stopped. */
export async function noteNoCopy(
  opening: Promise<UdonSession> | undefined,
  error: unknown,
): Promise<void> {
  const problem = error instanceof Error ? error.message : String(error);
  try {
    const session = await opening;
    session?.noteStop(
      `This session could not get a copy of the project, so Udon stopped it. ${problem}`,
    );
  } catch {
    // The session did not open in its copy, and its record says so already.
  }
}
