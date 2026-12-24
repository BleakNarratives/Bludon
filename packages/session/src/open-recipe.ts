import type { Sandbox } from '@udon/provider-api';
import type { SharedFiles } from '@udon/workspace';

import { buildState } from './builder.ts';
import { prepareSandbox } from './environment.ts';
import type { SandboxEnvironment } from './environment.ts';
import type { SandboxPlaceOptions } from './workplace.ts';

/**
 * Starts the recipe of the project. When something was missing in a new sandbox, a builder saves it
 * for the next one. Without a wall, a recipe would install things on the computer of the developer.
 */
export function openRecipe(
  { approve, onEvent, project, provider }: SandboxPlaceOptions,
  sandbox: Sandbox,
  { files, folder }: { readonly files: SharedFiles; readonly folder: string },
): SandboxEnvironment | undefined {
  if (sandbox.isOnSharedMachine) {
    return undefined;
  }
  let hasInstalled = false;
  const environment = prepareSandbox(
    files,
    { own: folder, there: sandbox.folder },
    {
      approve,
      onNews: (news) => {
        hasInstalled ||= news.state === 'ready';
        onEvent({ ...news, type: 'environment' });
      },
    },
  );
  const closing = new AbortController();
  const build = async (): Promise<void> => {
    const { problem } = await environment.first;
    if (!hasInstalled || problem !== undefined || sandbox.save === undefined) {
      return;
    }
    try {
      await buildState(project, provider, closing.signal);
    } catch {
      // The next sandbox runs the steps itself, as this one did.
    }
  };
  const building = build();
  return {
    ...environment,
    [Symbol.asyncDispose]: async () => {
      closing.abort();
      await environment[Symbol.asyncDispose]();
      await building;
    },
  };
}
