import { z } from 'zod';

import { callService } from './service-call.ts';
import type { Service } from './service-call.ts';

/** The smallest plan of Steel allows one hour. */
const LONGEST_MS = 3_600_000;

const created = z.object({ id: z.string(), websocketUrl: z.string() });
const found = z.object({ status: z.string() });

export interface SteelBrowser {
  readonly id: string;
  /** Whoever has it controls the browser. */
  readonly url: string;
}

/** Steel ends the browser by itself when nobody uses it for `idleMs`, also after a crash of Udon. */
export async function createSteelBrowser(
  steel: Service,
  key: string,
  idleMs: number,
): Promise<SteelBrowser> {
  const body = { inactivityTimeout: idleMs, timeout: LONGEST_MS };
  const answer = created.parse(await callService(steel, key, { body, path: '/sessions' }));
  return { id: answer.id, url: answer.websocketUrl };
}

export async function isSteelBrowserLive(
  steel: Service,
  key: string,
  { id }: SteelBrowser,
): Promise<boolean> {
  const { status } = found.parse(await callService(steel, key, { path: `/sessions/${id}` }));
  return status === 'live';
}

export async function releaseSteelBrowser(
  steel: Service,
  key: string,
  { id }: SteelBrowser,
): Promise<void> {
  await callService(steel, key, { body: {}, path: `/sessions/${id}/release` });
}
