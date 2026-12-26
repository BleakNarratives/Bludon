import type { Api, Model } from '@earendil-works/pi-ai';
import type { AgentSession } from '@earendil-works/pi-coding-agent';
import type { UdonEvent } from '@udon/events';
import type { ModelExtensions } from '@udon/provider-api';

import { goOnElsewhere } from './go-on-elsewhere.ts';
import type { Route } from './route.ts';
import { shortenLong } from './shorten.ts';
import { readModelId } from './ways.ts';
import type { Way, Ways } from './ways.ts';

export interface LoadedPlugins extends ModelExtensions {
  /** The providers that cannot load, with the reason. */
  readonly problems: ReadonlyMap<string, unknown>;
}

/** Loads the plugins of all ways, because the work can go on with any of them. */
export async function loadPlugins(
  route: Route,
  { home, onEvent }: { readonly home: string; readonly onEvent: (event: UdonEvent) => void },
): Promise<LoadedPlugins> {
  const factories = [goOnElsewhere(route, onEvent), shortenLong];
  const paths: string[] = [];
  const problems = new Map<string, unknown>();
  const names = route.all.flatMap((ways) => ways.all.map(({ provider }) => provider));
  for (const name of new Set(names)) {
    try {
      const plugin = await route.ways.findPlugin(name)?.load(home);
      factories.push(...(plugin?.factories ?? []));
      paths.push(...(plugin?.paths ?? []));
    } catch (error) {
      problems.set(name, error);
    }
  }
  return { factories, paths, problems };
}

/** Starts with the first way that is free. Gives what the developer must know about the others. */
export async function connectWays(
  session: AgentSession,
  ways: Ways,
  problems: LoadedPlugins['problems'],
): Promise<string> {
  const notice = leaveOutMissing(session, ways, problems);
  await session.setModel(findModel(session, ways, ways.use()));
  return notice;
}

/**
 * A model that is not connected is left out, because not everyone in a project has all of its
 * models. Throws when none is left.
 */
export function leaveOutMissing(
  session: AgentSession,
  ways: Ways,
  problems: LoadedPlugins['problems'],
): string {
  const found = new Set<string>();
  const missing = new Map<string, unknown>();
  for (const way of ways.all) {
    try {
      if (problems.has(way.provider)) {
        throw problems.get(way.provider);
      }
      findModel(session, ways, way);
      found.add(way.model);
    } catch (error) {
      missing.set(way.model, error);
    }
  }
  const [reason] = missing.values();
  if (found.size === 0) {
    throw reason;
  }
  ways.keep(found);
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
