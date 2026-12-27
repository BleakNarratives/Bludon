import { NONE } from '@udon/config';
import type { Config, PersonalChoices } from '@udon/config';
import type { Topping } from '@udon/tui';

const OWN = 'own';
const READY = 'ready' as const;
const LIMITS = {
  high: { dollars: 20, week: 90 },
  low: { dollars: 5, week: 80 },
} as const;
const ABOUT =
  'Udon asks you before it goes on. The dollars are for one session with an API key, and the week is for a subscription.';

/** When Udon asks before it uses more. */
export function createSpending(limits: Config['spending'], group: string): Topping {
  const known = [
    {
      about: 'Udon never asks. The provider has its own limits.',
      id: NONE,
      name: 'none',
      state: READY,
    },
    { about: ABOUT, id: 'low', name: describe(LIMITS.low), state: READY },
    { about: ABOUT, id: 'high', name: describe(LIMITS.high), state: READY },
  ];
  const chosen =
    limits === NONE ? NONE : (['low', 'high'] as const).find((id) => isSame(LIMITS[id], limits));
  const own =
    limits === NONE || chosen !== undefined
      ? []
      : [{ about: 'It is in your personal file.', id: OWN, name: describe(limits), state: READY }];
  return {
    choices: [...known, ...own],
    chosen: chosen ?? OWN,
    group,
    id: 'spending',
    name: 'Ask at',
  };
}

/** Nothing when the limits stay as they are. */
export function readSpending(answer: string | undefined): PersonalChoices['spending'] {
  if (answer === 'low' || answer === 'high') {
    return LIMITS[answer];
  }
  return answer === NONE ? NONE : undefined;
}

function isSame(one: object, other: object): boolean {
  return Bun.deepEquals(one, other);
}

function describe({ dollars, week }: Exclude<Config['spending'], typeof NONE>): string {
  return [
    ...(dollars === undefined ? [] : [`$${dollars}`]),
    ...(week === undefined ? [] : [`${week} % of the week`]),
  ].join(' or ');
}
