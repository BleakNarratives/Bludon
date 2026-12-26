import type { Api, Model } from '@earendil-works/pi-ai';
import type { AgentSession } from '@earendil-works/pi-coding-agent';
import type { WatchJob } from '@udon/config';
import type { ModelProvider } from '@udon/provider-api';

import { findSmallModel } from './small-model.ts';
import type { Rule } from './ways.ts';

export interface WatchModels {
  readonly mayUse: Rule;
  readonly pi: AgentSession;
  readonly providers: readonly ModelProvider[];
}

/** The first model of the job that is connected and allowed, or nothing. */
export async function findWatchModel(
  { models }: Pick<WatchJob, 'models'>,
  { mayUse, pi, providers }: WatchModels,
): Promise<Model<Api> | undefined> {
  if (models.length === 0) {
    return findSmallModel(pi);
  }
  const found = await Promise.all(
    models
      .filter((model) => mayUse(readProvider(model)))
      .map(async (model) => {
        const provider = readProvider(model);
        const piName = providers.find(({ name }) => name === provider)?.piName ?? provider;
        const available = await pi.modelRuntime.getAvailable(piName).catch(() => []);
        return available.find(({ id }) => id === model.slice(provider.length + 1));
      }),
  );
  return found.find((model) => model !== undefined);
}

function readProvider(model: string): string {
  return model.slice(0, model.indexOf('/'));
}
