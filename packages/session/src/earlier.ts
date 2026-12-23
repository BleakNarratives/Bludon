import path from 'node:path';

import { SessionManager } from '@earendil-works/pi-coding-agent';
import type { JobRecord, SessionRow } from '@udon/workspace';

import type { OpenSessionOptions } from './options.ts';

export interface EarlierSession {
  readonly id: string;
  /** The first message of the developer. */
  readonly title: string;
  readonly usedAt: Date;
}

/** The earlier sessions of a repository, the last one first. */
export async function listSessions(home: string, repo: string): Promise<readonly EarlierSession[]> {
  const sessions = await SessionManager.list(repo, findTranscripts(home));
  return sessions.map(({ firstMessage, id, modified }) => ({
    id,
    title: firstMessage,
    usedAt: modified,
  }));
}

function findTranscripts(home: string): string {
  return path.join(home, 'state', 'transcripts');
}

export interface FoundSession {
  readonly row: SessionRow;
  readonly model: string;
  readonly conversation: SessionManager;
  readonly isNew: boolean;
}

/** Finds the session that the developer wants to go on with, or starts a new one. */
export function findOrStartSession(
  record: JobRecord,
  options: Pick<OpenSessionOptions, 'home' | 'model' | 'repo' | 'resume'>,
): FoundSession {
  const folder = findTranscripts(options.home);
  if (options.resume !== undefined) {
    const row = findEarlier(record, options.repo, options.resume);
    const conversation = SessionManager.open(row.transcript, folder, row.repo);
    return { conversation, isNew: false, model: options.model ?? row.model, row };
  }
  const { model, repo } = options;
  if (model === undefined) {
    throw new Error('Name a model with --model <provider>/<model>.');
  }
  const conversation = SessionManager.create(repo, folder);
  const transcript = conversation.getSessionFile();
  if (transcript === undefined) {
    throw new Error('Pi gave no file for the conversation.');
  }
  const row = { id: conversation.getSessionId(), model, repo, transcript };
  return { conversation, isNew: true, model, row };
}

function findEarlier(record: JobRecord, repo: string, wanted: string): SessionRow {
  if (wanted === 'latest') {
    const latest = record.latestSession(repo);
    if (latest === null) {
      throw new Error(`There is no session for ${repo}.`);
    }
    return latest;
  }
  const row = record.findSession(wanted);
  if (row === null) {
    throw new Error(`There is no session ${wanted}.`);
  }
  return row;
}
