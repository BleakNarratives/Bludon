import { stat } from 'node:fs/promises';
import path from 'node:path';

import { SessionManager } from '@earendil-works/pi-coding-agent';
import type { UdonEvent } from '@udon/events';
import { openRecord } from '@udon/workspace';
import type { JobRecord, SessionRow } from '@udon/workspace';

import type { OpenSessionOptions } from './options.ts';
import { toHistory } from './translate.ts';

export interface EarlierSession {
  readonly id: string;
  /** The first message of the developer. */
  readonly title: string;
  /** All that was said, to search in. */
  readonly text: string;
  readonly usedAt: Date;
  /** Missing when the record does not know the session. */
  readonly model: string | undefined;
  /** The sandbox provider. Null when the session works in the folder of the developer. */
  readonly sandbox: string | null;
  /** A Udon has it open now, so no other one can open it. */
  readonly isOpen: boolean;
}

/** The earlier sessions of a repository, the last one first. */
export async function listSessions(home: string, repo: string): Promise<readonly EarlierSession[]> {
  const sessions = await SessionManager.list(repo, findTranscripts(home));
  using record = await openRecord(home);
  return sessions.map(({ allMessagesText, firstMessage, id, modified }) => ({
    id,
    isOpen: record.isSessionOpen(id),
    model: record.findSession(id)?.model,
    sandbox: record.findJob(id)?.provider ?? null,
    text: allMessagesText,
    title: firstMessage,
    usedAt: modified,
  }));
}

/** Tells what was said in a session, without opening it. */
export async function readHistory(home: string, id: string): Promise<readonly UdonEvent[]> {
  using record = await openRecord(home);
  const row = record.findSession(id);
  if (row === null) {
    return [];
  }
  const conversation = SessionManager.open(row.transcript, findTranscripts(home), row.repo);
  return toHistory(conversation.buildSessionContext().messages);
}

/** Finds a session of any folder by its id, or the last one of this folder with `latest`. */
export async function findSession(
  home: string,
  repo: string,
  wanted: string,
): Promise<Pick<SessionRow, 'id' | 'repo'>> {
  using record = await openRecord(home);
  const row = findEarlier(record, repo, wanted);
  if (!(await isFolder(row.repo))) {
    throw new Error(`The folder of this session is gone: ${row.repo}`);
  }
  return row;
}

async function isFolder(place: string): Promise<boolean> {
  try {
    const found = await stat(place);
    return found.isDirectory();
  } catch {
    return false;
  }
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
  options: Pick<OpenSessionOptions, 'home' | 'model' | 'newId' | 'repo' | 'resume'>,
): FoundSession {
  const folder = findTranscripts(options.home);
  if (options.resume !== undefined) {
    const row = findEarlier(record, options.repo, options.resume);
    const conversation = SessionManager.open(row.transcript, folder, row.repo);
    return { conversation, isNew: false, model: options.model ?? row.model, row };
  }
  const { model, newId, repo } = options;
  if (model === undefined) {
    throw new Error('Name a model with --model <provider>/<model>.');
  }
  const conversation = SessionManager.create(
    repo,
    folder,
    newId === undefined ? {} : { id: newId },
  );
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
