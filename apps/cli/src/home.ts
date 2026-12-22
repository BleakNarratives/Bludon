import path from 'node:path';

import { claudeSubscription } from '@udon/model-claude-subscription';
import { fakeModel } from '@udon/model-fake';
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
