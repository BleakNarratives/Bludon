import { exists, mkdir } from 'node:fs/promises';
import path from 'node:path';

import type { ExtensionFactory } from '@earendil-works/pi-coding-agent';
import type { ModelProvider } from '@udon/provider-api';

import manifest from '../package.json' with { type: 'json' };
import { accounts } from './accounts.ts';

const BRIDGE = 'pi-claude-bridge';

/** Claude models through the developer's own Claude Code login. Udon never sees the login. */
export const claudeSubscription: ModelProvider = {
  accounts,
  load: async (home) => {
    const folder = await findBridge(home);
    await writeSettings(home);
    return { factories: [giveFolder(path.join(home, 'pi', 'claude-folder'))], paths: [folder] };
  },
  name: 'claude-subscription',
  piName: 'claude-bridge',
  title: 'Claude subscription',
};

/** Where the bridge keeps the folder of each session. */
const FOLDERS = Symbol.for('claude-bridge:sessionCwds');

/**
 * Claude Code starts on this computer, but the folder of a session can be inside of a container.
 * Then it starts in an empty folder. Its tools are those of Pi, so it never works there.
 */
function giveFolder(empty: string): ExtensionFactory {
  return (pi) => {
    // The bridge writes down the folder at the start of the session, so this comes after it.
    pi.on('before_agent_start', async (...[, { cwd, sessionManager }]) => {
      if (await exists(cwd)) {
        return;
      }
      await mkdir(empty, { mode: 0o700, recursive: true });
      const folders: unknown = Reflect.get(globalThis, FOLDERS);
      if (folders instanceof Map) {
        folders.set(sessionManager.getSessionId(), empty);
      }
    });
  };
}

/**
 * The bridge reads its own files, so it cannot live inside the compiled Udon.
 * Udon looks at the files itself, because Bun downloads a package that its resolver cannot find.
 */
async function findBridge(home: string): Promise<string> {
  const plugins = path.join(home, 'plugins');
  for (const root of [plugins, path.dirname(import.meta.dir)]) {
    const folder = path.join(root, 'node_modules', BRIDGE);
    if (await Bun.file(path.join(folder, 'package.json')).exists()) {
      return folder;
    }
  }
  const own = Bun.file(path.join(plugins, 'package.json'));
  if (!(await own.exists())) {
    // Bun then installs here, not in a project further up.
    await own.write(`${JSON.stringify({ private: true })}\n`);
  }
  // The program of Udon works as Bun too, so the developer needs neither Bun nor Node.
  throw new Error(
    `Claude subscription support is a separate plugin. Install it with:\n  BUN_BE_BUN=1 ${process.execPath} add --cwd ${plugins} --exact ${BRIDGE}@${manifest.dependencies[BRIDGE]}\nThen sign in with: claude auth login`,
  );
}

/** Keeps the developer's personal Claude Code hooks and plugins out of the sessions of Udon. */
async function writeSettings(home: string): Promise<void> {
  const file = Bun.file(path.join(home, 'pi', 'claude-bridge.json'));
  if (!(await file.exists())) {
    await file.write(`${JSON.stringify({ provider: { userSettings: false } })}\n`);
  }
}
