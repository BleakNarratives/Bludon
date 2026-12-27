import { z } from 'zod';

import { listLooks, looks } from './cares.ts';
import { findModels } from './jobs.ts';
import type { WorkJob } from './jobs.ts';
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

/** A job of a flow that also reads the whole work of a fleet, once, when all parts are there. */
export interface FleetReview {
  /** `<provider>/<model>`, or a name. Empty for the model of the lead. */
  readonly models: readonly string[];
  readonly name: string;
  readonly task: string;
}

/** What the project says about the fleets of many agents. */
export interface FleetRules {
  readonly checks: readonly FleetCheckRule[];
  /** The lead can add checks of its own. */
  readonly mayAdd: boolean;
  readonly reviews: readonly FleetReview[];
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
    reviews: [],
    split,
  };
}

/** Without a word of the project, the lead decides itself. */
export const AUTO: FleetRules = { checks: [], mayAdd: true, reviews: [], split: undefined };

/** The checks of a flow that a fleet has too. */
export function findReviews(workers: readonly WorkJob[]): readonly FleetReview[] {
  return workers
    .filter(({ isReadyCheck }) => isReadyCheck)
    .map(({ model, name, task }) => ({ models: model === undefined ? [] : [model], name, task }));
}

/** These agents work in each fleet too. */
export function addToFleet(
  rules: FleetRules | undefined,
  { checks = [], reviews = [] }: Partial<Pick<FleetRules, 'checks' | 'reviews'>>,
): FleetRules | undefined {
  if (checks.length === 0 && reviews.length === 0) {
    return rules;
  }
  const all = rules ?? AUTO;
  return {
    ...all,
    checks: [...all.checks, ...checks],
    reviews: [...all.reviews, ...reviews],
  };
}
