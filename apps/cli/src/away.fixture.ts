import path from 'node:path';

import { waitForFile } from './desk.fixture.ts';
import type { Desk } from './desk.fixture.ts';

const ENTER = '\r';
export const PAINT = { args: { command: 'echo blue > wall.txt' }, tool: 'bash' } as const;

/** The agent leaves a file where it works. */
export function createCopyWork(): Parameters<Desk['open']>[0] {
  return [PAINT, { text: 'It is painted.' }];
}

/** The file of `PAINT` in the copy of a session. */
export async function findPainted(desk: Desk): Promise<string | undefined> {
  const jobs = path.join(desk.home, 'jobs');
  const found = await Array.fromAsync(new Bun.Glob('*/*/wall.txt').scan({ cwd: jobs }));
  return found[0];
}

export async function useManualMode(desk: Desk): Promise<void> {
  await Bun.write(path.join(desk.home, 'state/screen.json'), '{"mode":"manual"}');
}

/** The first step says which process it belongs to, and ends when the test wants it. */
export function createWork(): Parameters<Desk['open']>[0] {
  const command =
    'echo $PPID > started.new; mv started.new started; for turn in $(seq 600); do [ -e go ] && break; sleep 0.1; done';
  return [{ args: { command }, tool: 'bash' }, { text: 'It is painted.' }];
}

export async function leaveWorking(desk: Desk, message: string): Promise<void> {
  await using screen = await desk.open(createWork());
  await screen.waitFor('What should');
  await screen.press(`${message}${ENTER}`);
  await waitForFile(desk.file('started'));
  await screen.press(`/background${ENTER}`);
  await screen.exited;
}
