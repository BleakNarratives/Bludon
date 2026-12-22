import path from "node:path";

import type { ModelProvider } from "@udon/provider-api";

import manifest from "../package.json" with { type: "json" };

const BRIDGE = "pi-claude-bridge";

/** Claude models through the developer's own Claude Code login. Udon never sees the login. */
export const claudeSubscription: ModelProvider = {
  load: async (home) => {
    const folder = await findBridge(home);
    await writeSettings(home);
    return { factories: [], paths: [folder] };
  },
  name: "claude-subscription",
  piName: "claude-bridge",
};

/** The bridge reads its own files, so it cannot live inside the compiled Udon. */
async function findBridge(home: string): Promise<string> {
  const plugins = path.join(home, "plugins");
  for (const start of [plugins, import.meta.dir]) {
    try {
      return path.dirname(await Bun.resolve(`${BRIDGE}/package.json`, start));
    } catch {
      // Not installed here. Try the next place.
    }
  }
  const own = Bun.file(path.join(plugins, "package.json"));
  if (!(await own.exists())) {
    // Bun then installs here, not in a project further up.
    await own.write(`${JSON.stringify({ private: true })}\n`);
  }
  throw new Error(
    `Claude subscription support is a separate plugin. Install it with:\n  bun add --cwd ${plugins} --exact ${BRIDGE}@${manifest.dependencies[BRIDGE]}\nThen sign in with: claude auth login`,
  );
}

/** Keeps the developer's personal Claude Code hooks and plugins out of the sessions of Udon. */
async function writeSettings(home: string): Promise<void> {
  const file = Bun.file(path.join(home, "pi", "claude-bridge.json"));
  if (!(await file.exists())) {
    await file.write(`${JSON.stringify({ provider: { userSettings: false } })}\n`);
  }
}
