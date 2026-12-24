import path from 'node:path';

import { claudeSubscription } from '@udon/model-claude-subscription';
import { fakeModel } from '@udon/model-fake';
import type { SandboxProvider } from '@udon/provider-api';
import { createLocalSandboxes } from '@udon/sandbox-local';
import { hasRecipe } from '@udon/session';
import { xdgConfig } from 'xdg-basedir';

/** The model providers that Pi does not have. */
export const PLUGINS = [claudeSubscription, fakeModel] as const;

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
  return createLocalSandboxes(path.join(home, 'sandboxes'));
}

/** The name for the folder of the developer itself. */
export const NO_SANDBOX = 'none';

/** What the developer asked for. Gives nothing when they leave it to Udon. */
export function nameSandbox(option: string | undefined): string | undefined {
  const name = option ?? Bun.env['UDON_SANDBOX'];
  return name === '' ? undefined : name;
}

/**
 * Picks the place of a new session. A project with a recipe opens in a container. Without one, a
 * container has none of the tools that the project needs, so the session works in its folder.
 * When no engine runs, `local` fails: Udon never goes to the folder in silence.
 */
export async function chooseSandbox(
  option: string | undefined,
  repo: string,
): Promise<string | undefined> {
  const name = nameSandbox(option) ?? ((await hasRecipe(repo)) ? 'local' : NO_SANDBOX);
  return name === NO_SANDBOX ? undefined : name;
}
