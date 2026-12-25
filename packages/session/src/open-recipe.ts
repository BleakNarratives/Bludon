import type { Sandbox } from '@udon/provider-api';
import type { SharedFiles } from '@udon/workspace';

import { buildState } from './builder.ts';
import { createCleanCheck } from './clean-check.ts';
import type { CleanCheck } from './clean-check.ts';
import { prepareSandbox } from './environment.ts';
import type { SandboxEnvironment } from './environment.ts';
import { tryRecipe } from './try-recipe.ts';
import type { TryRecipe } from './try-recipe.ts';
import type { SandboxPlaceOptions } from './workplace.ts';

export interface RecipeEnvironment extends SandboxEnvironment {
  /** What a session does with the recipe. */
  readonly calls: Pick<SandboxEnvironment, 'prepare'> & {
    /** Tries another recipe in an empty sandbox of the same kind. */
    readonly tryRecipe: TryRecipe;
    readonly cleanCheck: CleanCheck;
  };
}

/**
 * Starts the recipe of the project. When something was missing in a new sandbox, a builder saves it
 * for the next one. Without a wall, a recipe would install things on the computer of the developer.
 */
export function openRecipe(
  { gate, onEvent, project, provider, record }: SandboxPlaceOptions,
  sandbox: Sandbox,
  { files, folder }: { readonly files: SharedFiles; readonly folder: string },
): RecipeEnvironment | undefined {
  if (sandbox.isOnSharedMachine) {
    return undefined;
  }
  const environment = prepareSandbox(
    { list: files.list, runner: gate.hider.wrap(files.runner) },
    { own: folder, there: sandbox.folder },
    {
      gate,
      onNews: (news) => {
        onEvent({ ...news, type: 'environment' });
      },
    },
  );
  const closing = new AbortController();
  const build = async (): Promise<void> => {
    const { hasInstalled, problem } = await environment.first;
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
    calls: {
      cleanCheck: createCleanCheck({ files, folder, gate, project, provider, record }),
      prepare: environment.prepare,
      tryRecipe: async (text, watcher, signal) =>
        tryRecipe(text, { ...watcher, folder, provider, signal }),
    },
    [Symbol.asyncDispose]: async () => {
      closing.abort();
      await environment[Symbol.asyncDispose]();
      await building;
    },
  };
}
