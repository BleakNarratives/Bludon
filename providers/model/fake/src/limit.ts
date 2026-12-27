import type { AssistantMessage, Message } from '@earendil-works/pi-ai';
import { fauxAssistantMessage } from '@earendil-works/pi-ai/providers/faux';
import type { FauxResponseFactory } from '@earendil-works/pi-ai/providers/faux';
import type { ModelAccounts } from '@udon/provider-api';
import { z } from 'zod';

const MS = 1000;
const HTTP_OK = 200;
const PERCENT = 100;

/** The provider refuses, as Claude does when a limit is reached or nobody is signed in. */
export const refuseStep = z.strictObject({
  /** The limit, for example `five_hour`. With `login`, the account has no login. */
  refuses: z.string(),
  /** The limit ends after so long. */
  seconds: z.number().default(MS),
});

let account = '';

/** An answer with the text `account` names the one in use. */
export const accounts: ModelAccounts & { readonly current: () => string } = {
  current: () => account,
  key: 'fake',
  signIn: async (home, name) => {
    await Bun.write(`${home}/accounts/fake/${name}`, '');
  },
  use: (...[, name]) => {
    account = name;
  },
};

export function refuse({ refuses, seconds }: z.infer<typeof refuseStep>): FauxResponseFactory {
  return async (...[, options, , model]) => {
    if (refuses === 'login') {
      return fail('Not logged in · Please run /login');
    }
    const headers = {
      'anthropic-ratelimit-unified-representative-claim': refuses,
      'anthropic-ratelimit-unified-reset': String(Math.ceil(Date.now() / MS) + seconds),
      'anthropic-ratelimit-unified-status': 'rejected',
    };
    await options?.onResponse?.({ headers, status: HTTP_OK }, model);
    return fail(`Claude quota exceeded — rate limit (${refuses})`);
  };
}

/** Gives an answer, and says first how much of the week is used, when the test says so. */
export function tellWeek<Step extends object>(
  step: Step,
  answer: (step: Step, messages: readonly Message[]) => AssistantMessage,
): FauxResponseFactory {
  return async ({ messages }, options, ...[, model]) => {
    if ('week' in step && typeof step.week === 'number') {
      const headers = { 'anthropic-ratelimit-unified-7d-utilization': String(step.week / PERCENT) };
      await options?.onResponse?.({ headers, status: HTTP_OK }, model);
    }
    return answer(step, messages);
  };
}

function fail(errorMessage: string): ReturnType<typeof fauxAssistantMessage> {
  return fauxAssistantMessage('', { errorMessage, stopReason: 'error' });
}
