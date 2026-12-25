import type { Check } from '@udon/events';

import type { Role } from './theme.ts';

const MINUTE = 60;

const STATES = {
  failed: { role: 'asks', sign: '✗', word: 'failed' },
  passed: { role: 'ok', sign: '✓', word: 'passed' },
  runs: { role: 'works', sign: '·', word: 'runs' },
  stopped: { role: 'ink', sign: '·', word: 'stopped' },
} as const satisfies Record<Check['state'], { role: Role; sign: string; word: string }>;

export interface CheckWords {
  readonly role: Role;
  readonly sign: string;
  readonly word: string;
}

/** An old result says nothing about the files of now, so it loses its color. */
export function describeCheck({ isOld, state }: Check): CheckWords {
  const words = STATES[state];
  return isOld && state !== 'runs' ? { ...words, role: 'ink' } : words;
}

/** What came out, in a few words. A pass must not hide the tests that did not run. */
export function describeResult(check: Check): string {
  const { exitCode, isOld, seconds, skipped, state, step } = check;
  if (state === 'runs') {
    return step === '' ? '…' : `${step} …`;
  }
  const end = exitCode === null ? 'it did not end' : `exit code ${exitCode}`;
  const failure = step === '' ? end : `at: ${step}`;
  return [
    ...(state === 'failed' ? [failure] : []),
    describeTime(seconds),
    ...(skipped > 0 ? [`${skipped} ${skipped === 1 ? 'test' : 'tests'} did not run`] : []),
    ...(isOld ? ['the files changed since'] : []),
  ].join(' · ');
}

function describeTime(seconds: number): string {
  return seconds < MINUTE
    ? `${seconds} s`
    : `${Math.floor(seconds / MINUTE)} min ${seconds % MINUTE} s`;
}
