import path from 'node:path';

import { openEnvironment, RECIPE_FILE } from '@udon/environment';
import type { Environment, EnvironmentOptions, Prepared } from '@udon/environment';
import type { SharedFiles } from '@udon/workspace';

export interface SandboxEnvironment extends AsyncDisposable {
  /** Waits until the sandbox is ready. Rejects with `aborted` when the developer stops the wait. */
  readonly prepare: (signal?: AbortSignal) => Promise<Prepared>;
}

/** Starts to get the sandbox ready in the background, with the recipe of the project. */
export function prepareSandbox(
  files: SharedFiles,
  /** The project on this computer, and in the sandbox. */
  { own, there }: { readonly own: string; readonly there: string },
  { onNews, onOutput }: Pick<EnvironmentOptions, 'onNews' | 'onOutput'>,
): SandboxEnvironment {
  const closing = new AbortController();
  const environment = openEnvironment({
    folder: there,
    listFiles: files.list,
    loadRecipe: async () => {
      const file = Bun.file(path.join(own, RECIPE_FILE));
      return (await file.exists()) ? file.text() : undefined;
    },
    onNews,
    ...(onOutput !== undefined && { onOutput }),
    runner: files.runner,
    signal: closing.signal,
  });
  let first: Promise<Prepared> | undefined = environment.prepare();
  let last: Promise<unknown> = first;
  return {
    prepare: async (signal) => {
      // The first command also gets the problem of the first start.
      const early = first;
      first = undefined;
      const next = prepareAfter(environment, early);
      last = next;
      return untilStopped(next, signal);
    },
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
  return { env: now.env, ...(problem !== undefined && { problem }) };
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
