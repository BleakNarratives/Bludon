import path from 'node:path';

/** The folder of a copy is in here. */
export function findCopies(home: string): string {
  return path.join(home, 'jobs');
}

/** The record of the files of one session. */
export function findState(home: string, sessionId: string): string {
  return path.join(home, 'state', 'files', sessionId);
}

/** The name for the folder of the developer itself, or for a copy of it, without a sandbox. */
export const NO_SANDBOX = 'none';
