import { describeWay } from './ways.ts';
import type { Way } from './ways.ts';

/** Pi repeats a request after this text. The chat has shown the real reason already. */
export const GOES_ON = 'The provider is temporarily unavailable. Udon goes on with the next one.';

const MS = 1000;
/** Udon tries again after so long when the provider does not say when the limit ends. */
const USUAL_WAIT_MS = 1_800_000;
/** The developer can sign in at any time. */
const LOGIN_WAIT_MS = 60_000;
const MINUTE_MS = 60_000;
/** For example `seven_day_opus`. All other limits are for the whole account. */
const MODEL_LIMIT = /^seven_day_./u;
const LIMIT =
  /billing|credit balance|insufficient_quota|limit reached|out of budget|quota|usage limit/iu;
const NO_LOGIN =
  /authentication_failed|invalid authentication|not logged in|please run \/login|token has expired/iu;
const HEADER = 'anthropic-ratelimit-unified';

/** The provider says that a limit is reached. */
export interface Rejection {
  readonly until: number;
  /** All models of the account share the limit. */
  readonly isAccount: boolean;
}

export interface Problem extends Rejection {
  readonly text: string;
}

export function readRejection(headers: Readonly<Record<string, string>>): Rejection | undefined {
  if (headers[`${HEADER}-status`] !== 'rejected') {
    return undefined;
  }
  const reset = Number(headers[`${HEADER}-reset`]) * MS;
  const claim = headers[`${HEADER}-representative-claim`] ?? '';
  return {
    isAccount: !MODEL_LIMIT.test(claim),
    until: reset > Date.now() ? reset : Date.now() + USUAL_WAIT_MS,
  };
}

/** Says why a way cannot go on. Gives nothing for any other problem, which stays as it is. */
export function readProblem(
  way: Way,
  error: string | undefined,
  rejection: Rejection | undefined,
): Problem | undefined {
  if (error !== undefined && NO_LOGIN.test(error)) {
    const name = way.account === undefined ? '' : ` --name ${way.account}`;
    return {
      isAccount: true,
      text: `${describeWay(way)} has no login that works. Run: udon login ${way.provider}${name}.`,
      until: Date.now() + LOGIN_WAIT_MS,
    };
  }
  if (rejection !== undefined) {
    const text = `The limit of ${describeWay(way)} is reached until ${showTime(rejection.until)}.`;
    return { ...rejection, text };
  }
  return error !== undefined && LIMIT.test(error)
    ? {
        isAccount: true,
        text: `The limit of ${describeWay(way)} is reached.`,
        until: Date.now() + USUAL_WAIT_MS,
      }
    : undefined;
}

/** The next full minute, so the limit is over at the time that the developer reads. */
export function showTime(time: number): string {
  return new Date(Math.ceil(time / MINUTE_MS) * MINUTE_MS).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}
