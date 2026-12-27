import { z } from 'zod';

import { findModels, jobName } from './jobs.ts';
import type { WatchJob } from './jobs.ts';
import type { modelNames } from './model-names.ts';

const lookFor = z.string().trim().nonempty();

/** One small thing to look for. It needs a name of a model only when a small one is not enough. */
export const looks = z.record(
  jobName,
  z.union([lookFor, z.strictObject({ 'look-for': lookFor, model: z.string().optional() })]),
);

/** One thing that somebody cares about, in the form of the file. */
export interface Care {
  readonly lookFor: string;
  readonly model?: string | undefined;
  readonly name: string;
}

/** One agent looks for so many things. With more, a small model leaves some out. */
const AT_ONCE = 4;

export function listLooks(all: z.infer<typeof looks>): readonly Care[] {
  return Object.entries(all).map(([name, rule]) => {
    const { 'look-for': text, model } =
      typeof rule === 'string' ? { 'look-for': rule, model: undefined } : rule;
    return { lookFor: text, model, name };
  });
}

/**
 * The agents that look for these things. A thing is no agent of its own, because each agent reads
 * the whole work again. In a fleet they read along like its other checks.
 */
export function planCares(
  cares: readonly Care[],
  { models, name }: { readonly models: z.infer<typeof modelNames>; readonly name: string },
): readonly WatchJob[] {
  const byModel = Map.groupBy(cares, ({ model }) => model);
  const groups = [...byModel].flatMap(([model, all]) =>
    Array.from({ length: Math.ceil(all.length / AT_ONCE) }, (...[, index]) => ({
      all: all.slice(index * AT_ONCE, (index + 1) * AT_ONCE),
      model,
    })),
  );
  return groups.map(({ all, model }, index) => ({
    canStop: true,
    lookFor: describe(all),
    models: findModels(models, model),
    name: index === 0 ? name : `${name}-${index + 1}`,
    on: ['message', 'thinking', 'tool-call'],
  }));
}

function describe(cares: readonly Care[]): string {
  return [
    'Each line is one point. Begin a note with the name of its point.',
    ...cares.map(({ lookFor: text, name }) => `- ${name}: ${text}`),
  ].join('\n');
}
