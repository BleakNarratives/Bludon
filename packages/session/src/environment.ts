import path from 'node:path';

import { openEnvironment, readRecipe, RECIPE_FILE } from '@udon/environment';
import type { Environment, EnvironmentOptions, Prepared } from '@udon/environment';
import type { SharedFiles } from '@udon/workspace';

import type { AskRecipe } from './approval.ts';

const NOT_ALLOWED =
  'The developer did not allow the recipe of this project, so nothing is installed. They can read it and then run: udon environment';

export interface PrepareOptions extends Pick<EnvironmentOptions, 'onNews' | 'onOutput'> {
  /** Without it, the recipe runs at once. */
  readonly approve?: AskRecipe;
}

export interface SandboxEnvironment extends AsyncDisposable {
  /** The end of the first start, also when no command waits for it. */
  readonly first: Promise<Prepared>;
  /** Waits until the sandbox is ready. Rejects with `aborted` when the developer stops the wait. */
  readonly prepare: (signal?: AbortSignal) => Promise<Prepared>;
  /** Ends the programs of the recipe, for example a database. */
  readonly stop: () => Promise<void>;
}

/** Starts to get the sandbox ready in the background, with the recipe of the project. */
export function prepareSandbox(
  files: SharedFiles,
  /** The project on this computer, and in the sandbox. */
  { own, there }: { readonly own: string; readonly there: string },
  { approve, onNews, onOutput }: PrepareOptions,
): SandboxEnvironment {
  const closing = new AbortController();
  const environment = openEnvironment({
    folder: there,
    listFiles: files.list,
    loadRecipe: async () => {
      const file = Bun.file(path.join(own, RECIPE_FILE));
      const recipe = (await file.exists()) ? await file.text() : undefined;
      if (recipe === undefined || approve === undefined) {
        return recipe;
      }
      // The developer must see all of what they allow, so a recipe that is not valid ends here.
      readRecipe(recipe);
      const { signal } = closing;
      if (!(await untilStopped(approve(recipe, signal), signal))) {
        throw new Error(NOT_ALLOWED);
      }
      return recipe;
    },
    onNews,
    ...(onOutput !== undefined && { onOutput }),
    runner: files.runner,
    signal: closing.signal,
  });
  const first = environment.prepare();
  let untold: Promise<Prepared> | undefined = first;
  let last: Promise<unknown> = first;
  return {
    first,
    prepare: async (signal) => {
      // The first command also gets the problem of the first start.
      const early = untold;
      untold = undefined;
      const next = prepareAfter(environment, early);
      last = next;
      return untilStopped(next, signal);
    },
    stop: environment.stop,
    [Symbol.asyncDispose]: async () => {
      closing.abort();
      await last;
    },
  };
}

async function prepareAfter(
  environment: Environment,
  early: Promise<Prepared> | undefined,
): Promise<Prepared> {
  const before = await early;
  const now = await environment.prepare();
  const problem = now.problem ?? before?.problem;
  const note = now.note ?? before?.note;
  return {
    ...now,
    ...(note !== undefined && { note }),
    ...(problem !== undefined && { problem }),
  };
}

async function untilStopped<T>(work: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (signal === undefined) {
    return work;
  }
  const stopped = Promise.withResolvers<never>();
  const stop = (): void => {
    stopped.reject(new Error('aborted'));
  };
  signal.addEventListener('abort', stop);
  if (signal.aborted) {
    stop();
  }
  try {
    return await Promise.race([work, stopped.promise]);
  } finally {
    signal.removeEventListener('abort', stop);
  }
}
