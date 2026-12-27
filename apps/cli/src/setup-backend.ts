import { readRecipe, takeSetupHint } from '@udon/session';
import type { Backend } from '@udon/tui';

import { chooseSandbox, FOR_AGENT, listSandboxes } from './home.ts';

/** What `/setup` needs on the screen. */
export function createSetupBackend(
  home: string,
  repo: string,
  sandbox: string | undefined,
): Pick<Backend, 'findSetupPlace' | 'readRecipe' | 'takeSetupHint'> {
  return {
    findSetupPlace: async () => {
      const usual = await chooseSandbox(sandbox, repo);
      // These two have no wall, so a recipe never runs there.
      const name = usual === undefined || usual === 'local:folder' ? 'local' : usual;
      const provider = listSandboxes(home).find((one) => one.name === name);
      // It names one engine, because the session must stay there when it opens again.
      const chosen = await provider?.choose?.();
      return chosen?.name ?? name;
    },
    readRecipe: async () => readRecipe(repo),
    takeSetupHint: async () =>
      // The hint is for the developer, and an agent would take it away from them.
      Bun.env[FOR_AGENT] !== '1' && (await takeSetupHint(home, repo)),
  };
}
