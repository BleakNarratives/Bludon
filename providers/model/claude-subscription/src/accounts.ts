import { mkdir } from 'node:fs/promises';
import path from 'node:path';

import type { ModelAccounts } from '@udon/provider-api';

/** The account that Claude Code uses without Udon. */
const DEFAULT = 'default';
/** The folder that the developer chose themself, before Udon changed it. */
let usual: { readonly folder: string | undefined } | undefined;

/**
 * Each account has a folder of its own, where Claude Code keeps its login. The bridge reads the variable again for each call.
 */
export const accounts: ModelAccounts = {
  key: 'claude',
  signIn: async (home, name) => {
    const program = Bun.which('claude');
    if (program === null) {
      throw new Error('Install Claude Code first: https://code.claude.com');
    }
    const folder = findFolder(home, name);
    if (folder !== undefined) {
      await mkdir(folder, { mode: 0o700, recursive: true });
    }
    const login = Bun.spawn([program, 'auth', 'login'], {
      env: { ...Bun.env, CLAUDE_CONFIG_DIR: folder },
      stderr: 'inherit',
      stdin: 'inherit',
      stdout: 'inherit',
    });
    if ((await login.exited) !== 0) {
      throw new Error('The sign-in did not end. Nothing changed.');
    }
  },
  use: (home, name) => {
    const folder = findFolder(home, name);
    if (folder === undefined) {
      delete Bun.env['CLAUDE_CONFIG_DIR'];
    } else {
      Bun.env['CLAUDE_CONFIG_DIR'] = folder;
    }
  },
};

function findFolder(home: string, name: string): string | undefined {
  usual ??= { folder: Bun.env['CLAUDE_CONFIG_DIR'] };
  return name === DEFAULT ? usual.folder : path.join(home, 'accounts', 'claude', name);
}
