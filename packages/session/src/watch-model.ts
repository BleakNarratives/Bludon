import type { Api, Model } from '@earendil-works/pi-ai';
import type { AgentSession } from '@earendil-works/pi-coding-agent';
import type { WatchJob } from '@udon/config';
import type { ModelProvider } from '@udon/provider-api';

import { findSmallModel } from './small-model.ts';

interface Models {
  readonly pi: AgentSession;
  readonly providers: readonly ModelProvider[];
}

/** Gives nothing when the model of the job is not connected. */
export async function findWatchModel(
  { model }: WatchJob,
  { pi, providers }: Models,
): Promise<Model<Api> | undefined> {
  if (model === undefined) {
    return findSmallModel(pi);
  }
  const slash = model.indexOf('/');
  const provider = model.slice(0, slash);
  const piName = providers.find(({ name }) => name === provider)?.piName ?? provider;
  const models = await pi.modelRuntime.getAvailable(piName).catch(() => []);
  return models.find(({ id }) => id === model.slice(slash + 1));
}
