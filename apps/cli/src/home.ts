import path from 'node:path';

import { claudeSubscription } from '@udon/model-claude-subscription';
import { fakeModel } from '@udon/model-fake';
import type { SandboxProvider } from '@udon/provider-api';
import { createLocalSandboxes } from '@udon/sandbox-local';
import { createSailSandboxes, SAIL } from '@udon/sandbox-sail';
import { findUsualPlace, NO_SANDBOX } from '@udon/session';
import { xdgConfig } from 'xdg-basedir';

/** The model providers that Pi does not have. */
export const PLUGINS = [claudeSubscription, fakeModel] as const;

/** Where a session can go on. A plain folder of its own is only for tests and trials. */
export const PLACES = [
  { hasWall: false, id: NO_SANDBOX, name: 'Your folder' },
  { hasWall: true, id: 'local:docker', name: 'Docker' },
  { hasWall: true, id: 'local:podman', name: 'Podman' },
  { hasWall: true, id: 'local:apple', name: 'Apple container' },
  { hasWall: true, id: SAIL, isRemote: true, name: 'Sail' },
] as const;

export const DEFAULT_MODEL = 'claude-subscription/claude-opus-5-5';

export function findHome(): string {
  const home = Bun.env['UDON_HOME'];
  if (home !== undefined && home !== '') {
    return path.resolve(home);
  }
  if (xdgConfig === undefined) {
    throw new Error('Udon cannot find your home folder. Set UDON_HOME.');
  }
  return path.join(xdgConfig, 'udon');
}

/** The places where a session can work apart from the folder of the developer. */
export function listSandboxes(home: string): readonly SandboxProvider[] {
  return [...createLocalSandboxes(path.join(home, 'sandboxes')), createSailSandboxes(home)];
}

/** What the developer asked for. Gives nothing when they leave it to Udon. */
export function nameSandbox(option: string | undefined): string | undefined {
  const name = option ?? Bun.env['UDON_SANDBOX'];
  return name === '' ? undefined : name;
}

/**
 * Picks the place of a new session. When no engine runs, `local` fails: Udon never goes to the
 * folder of the developer in silence.
 */
export async function chooseSandbox(
  option: string | undefined,
  repo: string,
): Promise<string | undefined> {
  const named = nameSandbox(option);
  const { place } = named === undefined ? await findUsualPlace(findHome(), repo) : { place: named };
  return place === NO_SANDBOX ? undefined : place;
}
