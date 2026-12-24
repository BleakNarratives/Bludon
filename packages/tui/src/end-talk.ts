import type { Talk } from './talk.ts';

/** `goes on` lets the agent finish its work without a screen. */
export type Ending = 'ends' | 'goes on';

/** What the developer left behind. */
export interface LeftSession {
  /** Missing when nobody said anything. */
  readonly id: string | undefined;
  /** The agent works on without a screen. */
  readonly goesOn: boolean;
}

export async function endTalk(talk: Talk, how: Ending): Promise<LeftSession> {
  if (how === 'goes on') {
    return { goesOn: await talk.leave(), id: talk.sessionId };
  }
  await stopAndClose(talk);
  return { goesOn: false, id: talk.sessionId };
}

export async function stopAndClose(talk: Talk): Promise<void> {
  await talk.stop();
  await talk.close();
}
