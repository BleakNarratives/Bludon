import { clean } from '@udon/events';
import type { Decision } from '@udon/events';
import { readMemory } from '@udon/memory';
import type { MemoryText } from '@udon/memory';

import type { NewDecision } from './decisions.ts';
import { removeHidden } from './own-words.ts';
import { toPlainLine } from './work.ts';

export type Scope = NonNullable<Decision['memory']>['scope'];

export const KINDS = {
  company: {
    reason: 'For everybody in the company, and the agents of all of them can find it.',
    title: 'The company',
  },
  personal: { reason: 'For you, in every project.', title: 'The developer, in every project' },
  project: { reason: 'For all later sessions of this project.', title: 'This project' },
} as const satisfies Record<Scope, { reason: string; title: string }>;
export interface Step {
  readonly before: string;
  /** Who wrote the text of now, when that is somebody else. */
  readonly writer?: string | undefined;
  readonly isOwn: boolean;
  readonly name: string;
  readonly next: string;
  readonly scope: Scope;
}

/** The first way is always the one that the files show now. */
export function describeChange({
  before,
  isOwn,
  name,
  next,
  scope,
  writer = '',
}: Step): NewDecision {
  const { fact } = readClean(next === '' ? before : next);
  const [verb, yes, no] =
    next === ''
      ? ['forget', 'forget it', 'keep it']
      : ['remember', 'remember it', before === '' ? 'do not remember it' : 'leave it as it was'];
  return {
    basis: isOwn ? 'said' : 'guess',
    lines: compare(before, next),
    memory: { name, scope, texts: isOwn ? [next, before] : [before, next] },
    proof: '',
    reason: `${KINDS[scope].reason} Its name is ${name}.${writer}`,
    title: `${isOwn ? 'I' : 'May I'} ${verb}: ${fact}`,
    ways: isOwn ? [yes, no] : [no, yes],
  };
}

/** The new text comes first, so an old one that is long cannot push it off the screen. */
export function compare(before: string, next: string): string[] {
  return [...mark('+', next), ...mark('-', before)];
}

function mark(sign: string, text: string): string[] {
  if (text === '') {
    return [];
  }
  const { details, fact } = readClean(text);
  return [fact, ...details.split('\n')]
    .filter((line) => line.trim() !== '')
    .map((line, index) => `${sign}${index + 1} ${line}`);
}

/**
 * Somebody can write a memory without Udon. The file can hold a sign as plain letters, such as
 * `\u001b` in the YAML of the fact, so only the text that comes out of the file can be cleaned.
 */
function readClean(text: string): MemoryText {
  const { details, fact } = readMemory(text);
  return { details: clean(removeHidden(details)), fact: toPlainLine(removeHidden(fact)) };
}
