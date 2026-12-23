import { z } from 'zod';

/** Names one process for ever. The system reuses a process id, but not with the same start times. */
const processIdentity = z.strictObject({
  /** The start of the first process, which changes with each start of the computer. */
  bootedAt: z.string(),
  pid: z.int().positive(),
  startedAt: z.string(),
});

export type ProcessIdentity = Readonly<z.infer<typeof processIdentity>>;

interface ProcessRow {
  readonly pid: number;
  readonly group: number;
  readonly startedAt: string;
}

export async function identify(pid: number): Promise<ProcessIdentity> {
  const rows = await listProcesses();
  const row = rows.find((candidate) => candidate.pid === pid);
  if (row === undefined) {
    throw new Error('The command ended before it could start.');
  }
  return { bootedAt: bootTime(rows), pid, startedAt: row.startedAt };
}

export function parseIdentity(handle: string): ProcessIdentity {
  return processIdentity.parse(JSON.parse(handle));
}

/**
 * Gives those whose process group still runs.
 * The first process of the group can be gone while its children go on. The system does not give
 * its id to a new process as long as the group exists.
 */
export async function findRunning(
  identities: readonly ProcessIdentity[],
): Promise<readonly ProcessIdentity[]> {
  if (identities.length === 0) {
    return [];
  }
  const rows = await listProcesses();
  const bootedAt = bootTime(rows);
  return identities.filter((identity) => {
    const leader = rows.find((row) => row.pid === identity.pid);
    const isSame =
      leader === undefined
        ? rows.some((row) => row.group === identity.pid)
        : leader.startedAt === identity.startedAt;
    return identity.bootedAt === bootedAt && isSame;
  });
}

export async function groupMembers(group: number): Promise<readonly number[]> {
  const rows = await listProcesses();
  return rows.filter((row) => row.group === group).map((row) => row.pid);
}

/** Gives false when the group does not exist. */
export function signalGroup(group: number, signal: 'SIGKILL' | 'SIGTERM'): boolean {
  try {
    process.kill(-group, signal);
    return true;
  } catch {
    return false;
  }
}

/** Says if a process of the group still runs. */
export function isGroupAlive(group: number): boolean {
  try {
    return process.kill(-group, 0);
  } catch {
    return false;
  }
}

function bootTime(rows: readonly ProcessRow[]): string {
  return rows.find((row) => row.pid === 1)?.startedAt ?? 'unknown';
}

async function listProcesses(): Promise<readonly ProcessRow[]> {
  // The fixed language and time zone keep the start times equal when the developer changes theirs.
  const child = Bun.spawn(['ps', '-axo', 'pid=,pgid=,stat=,lstart='], {
    env: { LC_ALL: 'C', PATH: '/usr/bin:/bin', TZ: 'UTC' },
    stderr: 'ignore',
    stdout: 'pipe',
    windowsHide: true,
  });
  const text = await child.stdout.text();
  const rows: ProcessRow[] = [];
  for (const line of text.split('\n')) {
    const match = /^\s*(?<pid>\d+)\s+(?<group>\d+)\s+(?<state>\S+)\s+(?<startedAt>.+?)\s*$/u.exec(
      line,
    );
    // A zombie has ended. It only waits for its parent to read the exit code.
    if (match?.groups !== undefined && match.groups['state']?.startsWith('Z') !== true) {
      rows.push({
        group: Number(match.groups['group']),
        pid: Number(match.groups['pid']),
        startedAt: match.groups['startedAt'] ?? '',
      });
    }
  }
  return rows;
}
