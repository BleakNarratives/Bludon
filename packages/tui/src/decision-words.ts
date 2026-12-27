import type { Decision } from '@udon/events';

import type { Role } from './theme.ts';

/** A word always says the same as the color. */
export const BASES = {
  guess: { role: 'works', text: 'a guess' },
  read: { role: 'info', text: 'a file says it' },
  said: { role: 'ok', text: 'you said it' },
  tried: { role: 'ok', text: 'the agent tried it' },
  unsaid: { role: 'asks', text: 'the agent did not say it' },
} as const satisfies Record<Decision['basis'], { role: Role; text: string }>;

/** The first one needs a look most. */
const ORDER = [
  'unsaid',
  'guess',
  'read',
  'said',
  'tried',
] as const satisfies readonly Decision['basis'][];

/** Puts first what the developer should read first. */
export function sortDecisions(decisions: readonly Decision[]): readonly Decision[] {
  return decisions.toSorted((one, other) => ORDER.indexOf(one.basis) - ORDER.indexOf(other.basis));
}

export function findOpen(decisions: readonly Decision[]): readonly Decision[] {
  return decisions.filter(({ state }) => state === 'open');
}

export function countDecisions(count: number): string {
  return count === 1 ? '1 decision' : `${count} decisions`;
}

/** Where a decision stands: what the developer said, or else what it stands on. */
export function describeState({ at, basis, state, ways }: Decision): {
  readonly role: Role;
  readonly text: string;
} {
  switch (state) {
    case 'open': {
      return BASES[basis];
    }
    case 'kept': {
      return { role: 'ok', text: 'you keep it' };
    }
    case 'changes': {
      return { role: 'works', text: 'changes now' };
    }
    case 'yours': {
      return { role: 'ok', text: `your way: ${ways[at] ?? ''}` };
    }
  }
}

/** Leaves out the folder and the variables at the start of a command, which say nothing about it. */
export function skipSetup(command: string): string {
  return command.replace(/^(?:(?:cd \S+|(?:export )?\w+=\S*) ?(?:;|&&) ?)+/u, '') || command;
}
