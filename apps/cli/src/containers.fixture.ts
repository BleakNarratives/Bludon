import { Database } from 'bun:sqlite';
import { mkdtemp, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { SandboxProvider } from '@udon/provider-api';
import { createLocalSandboxes } from '@udon/sandbox-local';
import { openRecord } from '@udon/workspace';

import type { Desk } from './desk.fixture.ts';

const STATE_LIMIT_MS = 120_000;
const CLOSE_LIMIT_MS = 30_000;

/** A session keeps its container, and nothing of a test may stay on the computer. */
export async function removeSandboxes(desk: Desk): Promise<void> {
  await waitForClose(desk);
  const docker = findDocker(desk);
  for (const sandbox of readSandboxes(desk)) {
    const found = await docker?.reopen(sandbox);
    await found?.destroy();
  }
  await docker?.clearSaved?.(({ project }) => project === desk.repo);
}

/** A session still stops its container for a moment after its screen has gone. */
async function waitForClose({ home }: Desk): Promise<void> {
  using record = await openRecord(home);
  using jobs = new Database(path.join(home, 'state/record.db'), { readonly: true });
  const sessions = jobs.query<{ id: string }, []>('SELECT id FROM sessions').all();
  const end = performance.now() + CLOSE_LIMIT_MS;
  while (sessions.some(({ id }) => record.isSessionOpen(id)) && performance.now() < end) {
    await Bun.sleep(100);
  }
}

/** Waits until Udon saved what is installed for the project. */
export async function waitForState(desk: Desk): Promise<void> {
  const end = performance.now() + STATE_LIMIT_MS;
  while (!(await hasState(desk)) && performance.now() < end) {
    await Bun.sleep(200);
  }
}

async function hasState(desk: Desk): Promise<boolean> {
  const projects: string[] = [];
  await findDocker(desk)?.clearSaved?.(({ project }) => {
    projects.push(project);
    return false;
  });
  return projects.includes(desk.repo);
}

function findDocker({ home }: Desk): SandboxProvider | undefined {
  return createLocalSandboxes(home).find(({ name }) => name === 'local:docker');
}

export function readSandboxes({ home }: Desk): readonly string[] {
  using record = new Database(path.join(home, 'state/record.db'), { readonly: true });
  const jobs = record.query<{ sandbox: string }, []>('SELECT sandbox FROM jobs').all();
  return jobs.map(({ sandbox }) => sandbox);
}

/** Says if the engine still has this container. */
export async function hasSandbox(desk: Desk, sandbox: string): Promise<boolean> {
  return (await findDocker(desk)?.reopen(sandbox)) !== undefined;
}

/** Gives a PATH with only these programs. */
export async function linkPrograms(...names: readonly string[]): Promise<string> {
  const programs = await mkdtemp(path.join(tmpdir(), 'udon-programs-'));
  await Promise.all(
    names.map(async (name) => symlink(String(Bun.which(name)), path.join(programs, name))),
  );
  return programs;
}

export function findFreePort(): number {
  using server = Bun.serve({ fetch: () => new Response(), port: 0 });
  return Number(server.port);
}
