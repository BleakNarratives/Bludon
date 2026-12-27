import { SettingsManager } from '@earendil-works/pi-coding-agent';
import type { ModelRuntime } from '@earendil-works/pi-coding-agent';
import type { ModelProvider } from '@udon/provider-api';

import { addEndpoint, removeEndpoint } from './endpoints.ts';
import type { Endpoint } from './endpoints.ts';
import { listPluginModels } from './pi.ts';
import { openPiHome, openRuntime } from './runtime.ts';

export { isSmallModel } from './small-model.ts';

/** Questions and news of a sign-in. The screen shows them. */
export type SignInDialog = Parameters<ModelRuntime['login']>[2];
export type SignInWay = Parameters<ModelRuntime['login']>[1];

export interface ModelSource {
  readonly id: string;
  readonly name: string;
  readonly isConnected: boolean;
  /** `oauth` is an account or a subscription, `api_key` is a key. */
  readonly ways: readonly SignInWay[];
}

export interface ModelChoice {
  /** `<provider>/<model>`. */
  readonly id: string;
  readonly name: string;
  /** The name of the provider, for a person. */
  readonly source: string;
}

/** Connects the providers that Pi has, and any API that is compatible with OpenAI or Anthropic. */
export interface ModelAccess {
  readonly sources: () => readonly ModelSource[];
  /** The models that the developer can use now. */
  readonly models: () => Promise<readonly ModelChoice[]>;
  readonly signIn: (id: string, way: SignInWay, dialog: SignInDialog) => Promise<void>;
  /** Forgets the login, and the address when the developer added it. */
  readonly signOut: (id: string) => Promise<void>;
  /** Adds an API at an address of the developer, and gives its models. */
  readonly connect: (endpoint: Endpoint, key: string) => Promise<readonly string[]>;
}

export async function openModelAccess(
  home: string,
  plugins: readonly ModelProvider[],
): Promise<ModelAccess> {
  const piHome = await openPiHome(home);
  const runtime = await openRuntime(piHome);
  return {
    connect: async (endpoint, key) => {
      const names = [
        ...plugins.map(({ name }) => name),
        ...runtime.getProviders().map(({ id }) => id),
      ];
      if (names.includes(endpoint.id)) {
        throw new Error(
          `The name "${endpoint.id}" is taken. Pick another one, or remove it first: udon logout ${endpoint.id}`,
        );
      }
      const ids = await addEndpoint(piHome, endpoint, key);
      if (key !== '') {
        await saveKey(piHome, endpoint.id, key);
      }
      return ids.map((id) => `${endpoint.id}/${id}`);
    },
    models: async () => {
      const [available, ...fromPlugins] = await Promise.all([
        runtime.getAvailable(),
        ...plugins.map(async (plugin) => listPluginModels(plugin, home)),
      ]);
      const own = available.map(({ id, name, provider }) => ({
        id: `${provider}/${id}`,
        name,
        source: runtime.getProvider(provider)?.name ?? provider,
      }));
      return [...fromPlugins.flat(), ...own];
    },
    signIn: async (id, way, dialog) => signIn({ dialog, id, piHome, runtime, way }),
    signOut: async (id) => {
      findSource(runtime, id);
      await runtime.logout(id);
      await removeEndpoint(piHome, id);
    },
    sources: () => listSources(runtime),
  };
}

interface SignInRequest {
  readonly runtime: ModelRuntime;
  readonly piHome: string;
  readonly id: string;
  readonly way: SignInWay;
  readonly dialog: SignInDialog;
}

async function signIn({ dialog, id, piHome, runtime, way }: SignInRequest): Promise<void> {
  if (!findSource(runtime, id).ways.includes(way)) {
    throw new Error(
      way === 'oauth'
        ? `"${id}" has no sign-in with an account. Use a key.`
        : `"${id}" takes no key. Run this in a terminal and sign in with an account.`,
    );
  }
  const prompt: SignInDialog['prompt'] = async (question) => {
    const answer = await dialog.prompt(question);
    if (way === 'oauth' || question.type !== 'secret') {
      return answer;
    }
    if (answer.trim() === '') {
      throw new Error('The key is empty. Nothing changed.');
    }
    return escapeKey(answer);
  };
  const settings = SettingsManager.create(piHome, piHome, { projectTrusted: false });
  await runtime.login(
    id,
    way,
    { ...dialog, prompt },
    { agentName: 'Udon', getDeviceId: () => settings.getOrCreateDeviceId() },
  );
  await settings.flush();
}

/** A new address exists only for a runtime that starts after it. */
async function saveKey(piHome: string, id: string, key: string): Promise<void> {
  const runtime = await openRuntime(piHome);
  const answer = Promise.resolve(escapeKey(key));
  await runtime.login(id, 'api_key', {
    notify: () => {
      // There is no news in the login with a key.
    },
    prompt: async () => answer,
  });
}

function findSource(runtime: ModelRuntime, id: string): ModelSource {
  const source = listSources(runtime).find((candidate) => candidate.id === id);
  if (source === undefined) {
    throw new Error(`Udon does not know the provider "${id}". See: udon login`);
  }
  return source;
}

function listSources(runtime: ModelRuntime): readonly ModelSource[] {
  return runtime.getProviders().map(({ auth, id, name }) => {
    const ways: SignInWay[] = [];
    // Anthropic does not allow the login of a Claude subscription in other products. See SPEC.md.
    if (auth.oauth !== undefined && id !== 'anthropic') {
      ways.push('oauth');
    }
    if (auth.apiKey?.login !== undefined) {
      ways.push('api_key');
    }
    return { id, isConnected: runtime.hasConfiguredAuth(id), name, ways };
  });
}

/** Pi runs a stored key that starts with `!` as a command and fills in `$NAME`. A key is only text. */
function escapeKey(key: string): string {
  return key.trim().replaceAll('$', '$$$$').replace(/^!/u, '$!');
}
