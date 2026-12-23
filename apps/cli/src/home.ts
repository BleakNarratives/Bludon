import path from 'node:path';

import { claudeSubscription } from '@udon/model-claude-subscription';
import { fakeModel } from '@udon/model-fake';
import type { SandboxProvider } from '@udon/provider-api';
import { createLocalSandboxes } from '@udon/sandbox-local';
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
  return [createLocalSandboxes(path.join(home, 'sandboxes'))];
}

/** The developer turns a sandbox on, because Udon cannot install the packages of a project in it yet. */
export function chooseSandbox(option: string | undefined): string | undefined {
  const name = option ?? Bun.env['UDON_SANDBOX'];
  return name === '' ? undefined : name;
}
