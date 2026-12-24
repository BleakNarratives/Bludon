import { Database } from 'bun:sqlite';
import path from 'node:path';

import { createLocalSandboxes } from '@udon/sandbox-local';

import type { Desk } from './desk.fixture.ts';

/** A session keeps its container, and nothing of a test may stay on the computer. */
export async function removeSandboxes(desk: Desk): Promise<void> {
  const docker = createLocalSandboxes(desk.home).find(({ name }) => name === 'local:docker');
  for (const sandbox of readSandboxes(desk)) {
    const found = await docker?.reopen(sandbox);
    await found?.destroy();
  }
}

export function readSandboxes({ home }: Desk): readonly string[] {
  using record = new Database(path.join(home, 'state/record.db'), { readonly: true });
  const jobs = record.query<{ sandbox: string }, []>('SELECT sandbox FROM jobs').all();
  return jobs.map(({ sandbox }) => sandbox);
}
