import type { CommandRequest } from '@udon/provider-api';

const MS_PER_SECOND = 1000;

/** Gives the reason when the command must stop before its end. */
export function createStopper({
  signal,
  timeoutSeconds,
}: CommandRequest): Disposable & { readonly stopped: Promise<Error> } {
  const { promise, resolve } = Promise.withResolvers<Error>();
  const onAbort = (): void => {
    resolve(new Error('aborted'));
  };
  signal?.addEventListener('abort', onAbort, { once: true });
  if (signal?.aborted === true) {
    onAbort();
  }
  const timer =
    timeoutSeconds === undefined
      ? undefined
      : setTimeout(() => {
          resolve(new Error(`timeout:${timeoutSeconds}`));
        }, timeoutSeconds * MS_PER_SECOND);
  return {
    [Symbol.dispose]: () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    },
    stopped: promise,
  };
}
