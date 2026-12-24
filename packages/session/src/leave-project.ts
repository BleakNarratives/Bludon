import path from 'node:path';

import { refuseHome, startCopy } from '@udon/workspace';
import type { JobRecord } from '@udon/workspace';

import { findCopies, findState, NO_SANDBOX } from './job-places.ts';

const END = 'Udon moved this work to a copy. Go on from where you were.';

export interface LeaveOptions {
  readonly home: string;
  readonly project: string;
  readonly record: JobRecord;
  readonly sessionId: string;
}

/** Gives the session a copy of its own from the next start on, and gives what the agent must know. */
export async function leaveProject({
  home,
  project,
  record,
  sessionId,
}: LeaveOptions): Promise<string> {
  const folder = await copyFor({ home, project, sessionId });
  record.saveJob(sessionId, { folder, provider: NO_SANDBOX, sandbox: '' });
  return `[Udon] The developer left, and you go on without them. From now on you work in ${folder}, a copy of the project with all of its files. Do not change anything in ${project} any more, because the developer works there. They bring your work over later. What you started in the background has stopped, and Udon did not run your last tool call. ${END}`;
}

/** Copies the project for one session, and gives the folder of the copy. */
export async function copyFor({
  home,
  project,
  sessionId,
}: Omit<LeaveOptions, 'record'>): Promise<string> {
  await refuseHome(project, home);
  const folder = path.join(findCopies(home), sessionId, path.basename(project));
  await startCopy(project, { folder, state: findState(home, sessionId) });
  return folder;
}

/** Leaves out what Udon told the agent, because the developer did not write it. */
export function dropLeaveNotice(message: string): string {
  const end = message.indexOf(END);
  return end === -1 ? message : message.slice(end + END.length).trimStart();
}
