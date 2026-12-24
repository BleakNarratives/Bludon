import { exists, readdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';

import type { Sandbox, SandboxProvider } from '@udon/provider-api';
import { findProject, hasCopyWork, hasSandboxWork, openRecord } from '@udon/workspace';
import type { JobRecord, OldJob } from '@udon/workspace';

import { findCopies, findState } from './job-places.ts';

const DAY_MS = 86_400_000;
const SANDBOX_DAYS = 7;
const COPY_DAYS = 30;
/** A new one also gets the newest packages. */
const STATE_DAYS = 30;
const GONE = '.gone';

/** An old session with work that is nowhere else. Only the developer deletes it. */
export interface OldWork {
  readonly sessionId: string;
  readonly usedAt: Date;
}

export interface CleanerOptions {
  readonly home: string;
  readonly sandboxes: readonly SandboxProvider[];
  /** Ends the work after the session that it looks at now. */
  readonly signal: AbortSignal;
}

export interface Cleaner {
  /**
   * Deletes the old sandboxes and copies that hold no work of their own, in all projects.
   * Gives the old sessions of this folder that do.
   */
  readonly clean: (repo: string) => Promise<readonly OldWork[]>;
  /** Deletes the sandbox and the copy of a session, with the work in them. */
  readonly deleteWork: (sessionId: string) => Promise<void>;
  /** The same, and the conversation too. The session stays when its sandbox does, so nobody forgets a machine. */
  readonly deleteSession: (sessionId: string) => Promise<void>;
}

export function createCleaner(options: CleanerOptions): Cleaner {
  let last: Promise<unknown> = Promise.resolve();
  // Two at a time would find the sessions of each other locked.
  const inOrder = async <T>(work: () => Promise<T>): Promise<T> => {
    const before = last;
    const done = Promise.withResolvers<true>();
    last = done.promise;
    await before;
    try {
      return await work();
    } finally {
      done.resolve(true);
    }
  };
  return {
    clean: async (repo) => inOrder(async () => clean(options, repo)),
    deleteSession: async (sessionId) => inOrder(async () => deleteSession(options, sessionId)),
    deleteWork: async (sessionId) => inOrder(async () => deleteWork(options, sessionId)),
  };
}

async function clean(options: CleanerOptions, repo: string): Promise<readonly OldWork[]> {
  using record = await openRecord(options.home);
  await removeGone(options.home);
  const found: OldWork[] = [];
  for (const job of record.oldJobs(Date.now() - SANDBOX_DAYS * DAY_MS)) {
    if (options.signal.aborted) {
      break;
    }
    if ((await holdsWork(options, record, job)) && job.repo === repo) {
      found.push({ sessionId: job.sessionId, usedAt: new Date(job.usedAt) });
    }
  }
  await clearStates(options);
  return found;
}

/** What is installed for a project is only a faster start, so nobody has to ask. */
async function clearStates({ sandboxes, signal }: CleanerOptions): Promise<void> {
  for (const { clearSaved } of sandboxes) {
    try {
      await clearSaved?.(
        async ({ project, savedAt }) =>
          !signal.aborted &&
          (savedAt.getTime() < Date.now() - STATE_DAYS * DAY_MS || !(await exists(project))),
      );
    } catch {
      // The next start tries again.
    }
  }
}

/** Deletes what holds no work. Says if something stays because of its work. */
async function holdsWork(
  options: CleanerOptions,
  record: JobRecord,
  job: OldJob,
): Promise<boolean> {
  try {
    using held = new DisposableStack();
    held.use(record.lockSession(job.sessionId));
    const place = { folder: job.folder, state: findState(options.home, job.sessionId) };
    const sandbox = await findSandbox(options, job);
    if (sandbox !== undefined && (await isInUse(sandbox, place))) {
      return true;
    }
    await forgetSandbox(record, job, sandbox);
    if (!isCopy(options.home, job) || !(await exists(job.folder))) {
      return false;
    }
    if (job.usedAt > Date.now() - COPY_DAYS * DAY_MS) {
      return false;
    }
    if (await orUnclear(hasCopyWork(place, await findProject(job.repo)))) {
      return true;
    }
    await deleteCopy(options.home, job);
  } catch {
    // It is open, its engine is off, or its project is not there. The next start tries again.
  }
  return false;
}

/** When Udon cannot tell, the work stays and the developer decides. */
async function orUnclear(answer: Promise<boolean>): Promise<boolean> {
  try {
    return await answer;
  } catch {
    return true;
  }
}

async function isInUse(
  sandbox: Sandbox,
  place: { readonly folder: string; readonly state: string },
): Promise<boolean> {
  const hasWork = await orUnclear(hasSandboxWork(place, sandbox));
  if (hasWork) {
    await sandbox.suspend();
  }
  return hasWork;
}

async function deleteWork(options: CleanerOptions, sessionId: string): Promise<void> {
  using record = await openRecord(options.home);
  using held = new DisposableStack();
  held.use(record.lockSession(sessionId));
  await dropPlace(options, record, sessionId);
}

async function deleteSession(options: CleanerOptions, sessionId: string): Promise<void> {
  using record = await openRecord(options.home);
  using held = new DisposableStack();
  held.use(record.lockSession(sessionId));
  await dropPlace(options, record, sessionId);
  const session = record.findSession(sessionId);
  await rm(findState(options.home, sessionId), { force: true, recursive: true });
  if (session !== null) {
    await rm(session.transcript, { force: true });
  }
  record.dropSession(sessionId);
}

async function dropPlace(
  options: CleanerOptions,
  record: JobRecord,
  sessionId: string,
): Promise<void> {
  const job = record.findJob(sessionId);
  if (job === null) {
    return;
  }
  const own = { ...job, sessionId };
  await forgetSandbox(record, own, await findSandbox(options, job));
  if (isCopy(options.home, own)) {
    await deleteCopy(options.home, own);
  }
}

type Job = Pick<OldJob, 'folder' | 'provider' | 'sandbox' | 'sessionId'>;

async function findSandbox(
  { sandboxes }: CleanerOptions,
  { provider, sandbox }: Pick<Job, 'provider' | 'sandbox'>,
): Promise<Sandbox | undefined> {
  if (sandbox === '') {
    return undefined;
  }
  const found = sandboxes.find(({ name }) => name === provider);
  if (found === undefined) {
    throw new Error(`Udon does not know the sandbox "${provider}".`);
  }
  return found.reopen(sandbox);
}

/** The session gets a new sandbox when it opens again. */
async function forgetSandbox(
  record: JobRecord,
  { folder, provider, sandbox, sessionId }: Job,
  found: Sandbox | undefined,
): Promise<void> {
  await found?.destroy();
  if (sandbox !== '') {
    record.saveJob(sessionId, { folder, provider, sandbox: '' });
  }
}

/** Only a folder that Udon made may go. The other one is the project of the developer. */
function isCopy(home: string, { folder, sessionId }: Job): boolean {
  return path.dirname(folder) === path.join(findCopies(home), sessionId);
}

/** The folder first gets another name, so a crash never leaves a half copy that looks whole. */
async function deleteCopy(home: string, { folder, sessionId }: Job): Promise<void> {
  const copy = path.dirname(folder);
  if (await exists(copy)) {
    await rename(copy, `${copy}${GONE}`);
  }
  await rm(findState(home, sessionId), { force: true, recursive: true });
  await rm(`${copy}${GONE}`, { force: true, recursive: true });
}

async function removeGone(home: string): Promise<void> {
  const copies = findCopies(home);
  if (!(await exists(copies))) {
    return;
  }
  for (const name of await readdir(copies)) {
    if (name.endsWith(GONE)) {
      await rm(path.join(copies, name), { force: true, recursive: true });
    }
  }
}
