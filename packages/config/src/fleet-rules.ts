import { z } from 'zod';

import { listLooks, looks } from './cares.ts';
import { findModels } from './jobs.ts';
import type { modelNames } from './model-names.ts';

export const fleetRules = z.strictObject({
  /** The lead can add checks for one request. */
  auto: z.boolean().default(true),
  /** Each one is an agent with one small responsibility. */
  checks: looks.default({}),
  /** How the lead splits the work, in the words of the developer. */
  split: z.string().trim().nonempty().optional(),
});

export interface FleetCheckRule {
  readonly lookFor: string;
  /** The first one that is connected does it. Empty for a small model of the session. */
  readonly models: readonly string[];
  readonly name: string;
}

/** What the project says about the fleets of many agents. */
export interface FleetRules {
  readonly checks: readonly FleetCheckRule[];
  /** The lead can add checks of its own. */
  readonly mayAdd: boolean;
  readonly split: string | undefined;
}

export function readFleetRules(
  { auto, checks, split }: z.infer<typeof fleetRules>,
  models: z.infer<typeof modelNames>,
): FleetRules {
  return {
    checks: listLooks(checks).map(({ lookFor, model, name }) => ({
      lookFor,
      models: findModels(models, model),
      name,
    })),
    mayAdd: auto,
    split,
  };
}

/** These agents read along in each fleet too. */
export function addToFleet(
  rules: FleetRules | undefined,
  more: readonly FleetCheckRule[],
): FleetRules | undefined {
  if (more.length === 0) {
    return rules;
  }
  const { checks, mayAdd, split } = rules ?? { checks: [], mayAdd: true, split: undefined };
  return { checks: [...checks, ...more], mayAdd, split };
}
