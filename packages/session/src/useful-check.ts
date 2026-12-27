import type { FleetCheckRule } from '@udon/config';
import type { Fleet } from '@udon/events';

/** A check that the lead chose for one request, and that found something real. */
export interface UsefulCheck {
  /** What the lead gave to a writer. */
  readonly found: readonly string[];
  readonly lookFor: string;
  readonly name: string;
}

/** Gives the check that helped most, without those that the project has already. */
export function findUseful(
  { checks, findings }: Fleet,
  rules: readonly FleetCheckRule[],
): UsefulCheck | undefined {
  const known = new Set(rules.map(({ name }) => name));
  const [best] = checks
    .filter(({ name }) => !known.has(name))
    .map(({ lookFor, name }) => ({
      found: findings
        .filter(({ check, state }) => check === name && state === 'sent')
        .map(({ text }) => text),
      lookFor,
      name,
    }))
    .toSorted((one, other) => other.found.length - one.found.length);
  return best === undefined || best.found.length === 0 ? undefined : best;
}
