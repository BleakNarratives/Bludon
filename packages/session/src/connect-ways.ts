import type { Api, Model } from '@earendil-works/pi-ai';
import type { AgentSession } from '@earendil-works/pi-coding-agent';
import type { UdonEvent } from '@udon/events';
import type { ModelExtensions } from '@udon/provider-api';

import { goOnElsewhere } from './go-on-elsewhere.ts';
import { readModelId } from './ways.ts';
import type { Way, Ways } from './ways.ts';

export interface LoadedPlugins extends ModelExtensions {
  /** The providers that cannot load, with the reason. */
  readonly problems: ReadonlyMap<string, unknown>;
}

/** Loads the plugins of all ways, because the work can go on with any of them. */
export async function loadPlugins(
  ways: Ways,
  { home, onEvent }: { readonly home: string; readonly onEvent: (event: UdonEvent) => void },
): Promise<LoadedPlugins> {
  const factories = [goOnElsewhere(ways, onEvent)];
  const paths: string[] = [];
  const problems = new Map<string, unknown>();
  for (const name of new Set(ways.all.map(({ provider }) => provider))) {
    try {
      const plugin = await ways.findPlugin(name)?.load(home);
      factories.push(...(plugin?.factories ?? []));
      paths.push(...(plugin?.paths ?? []));
    } catch (error) {
      problems.set(name, error);
    }
  }
  return { factories, paths, problems };
}

/**
 * Starts with the first way that is free. A model that is not connected is left out, because not
 * everyone in a project has all of its models. Gives what the developer must know about them.
 */
export async function connectWays(
  session: AgentSession,
  ways: Ways,
  problems: LoadedPlugins['problems'],
): Promise<string> {
  const found = new Map<string, Model<Api>>();
  const missing = new Map<string, unknown>();
  for (const way of ways.all) {
    try {
      if (problems.has(way.provider)) {
        throw problems.get(way.provider);
      }
      found.set(way.model, findModel(session, ways, way));
    } catch (error) {
      missing.set(way.model, error);
    }
  }
  const [reason] = missing.values();
  if (found.size === 0) {
    throw reason;
  }
  ways.keep(new Set(found.keys()));
  const model = found.get(ways.use().model);
  if (model !== undefined) {
    await session.setModel(model);
  }
  const left =
    missing.size === 0
      ? ''
      : `Udon cannot use ${[...missing.keys()].join(', ')}, and leaves it out. ${readReason(reason)}`;
  return `${ways.notice} ${left}`.trim();
}

function findModel({ modelRuntime }: AgentSession, ways: Ways, way: Way): Model<Api> {
  const { provider } = way;
  if (!ways.mayUse(provider)) {
    throw new Error(
      `Your config gives this project its own accounts, and "${provider}" is not one of them.`,
    );
  }
  const plugin = ways.findPlugin(provider);
  const piName = plugin?.piName ?? provider;
  if (modelRuntime.getProvider(piName) === undefined) {
    throw new Error(`Udon does not know the provider "${provider}". See: udon login`);
  }
  const model = modelRuntime.getModel(piName, readModelId(way));
  if (model === undefined) {
    const known = modelRuntime.getModels(piName).map(({ id }) => id);
    throw new Error(
      `"${provider}" has no model "${readModelId(way)}". It has: ${known.join(', ')}.`,
    );
  }
  // A plugin knows best if its login works.
  if (plugin === undefined && !modelRuntime.hasConfiguredAuth(piName)) {
    throw new Error(`"${provider}" is not connected. Run: udon login ${provider}`);
  }
  return model;
}

function readReason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
