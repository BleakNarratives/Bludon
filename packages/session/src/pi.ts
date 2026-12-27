import {
  createAgentSession,
  SessionManager,
  SettingsManager,
} from '@earendil-works/pi-coding-agent';
import type { AgentSession, defineTool } from '@earendil-works/pi-coding-agent';
import type { UdonEvent } from '@udon/events';
import type { ModelExtensions, ModelProvider } from '@udon/provider-api';

import { CallGuard } from './call-guard.ts';
import type { Permission } from './call-guard.ts';
import { loadPlugins } from './connect-ways.ts';
import type { Gateway } from './gateway.ts';
import { loadResources } from './resources.ts';
import { openRoute } from './route.ts';
import type { Route } from './route.ts';
import { openPiHome, openRuntime } from './runtime.ts';
import type { Spending } from './spending.ts';

/** What Pi takes itself when it knows the model from the start. */
const THINKING_LEVEL = 'medium';

export interface PiOptions {
  readonly home: string;
  /** The folder as the agent knows it. */
  readonly folder: string;
  /** The same folder on this computer, for `AGENTS.md` and the skills. */
  readonly repo: string;
  readonly conversation: SessionManager;
  /** `<provider>/<model>`, or a name from the config. */
  readonly model: string;
  /** The folder where the developer started. Its config says which models and accounts to use. */
  readonly project: string;
  readonly providers: readonly ModelProvider[];
  /** They take the place of Pi's tools with the same name. */
  readonly tools: readonly ReturnType<typeof defineTool>[];
  readonly onEvent: (event: UdonEvent) => void;
  /** How much the model thinks. Missing for what the settings say. */
  readonly thinking?: 'low';
  readonly mayGoOn?: (() => Promise<boolean>) | undefined;
  /** The services of the developer and of the team. Only the agent of a session has them. */
  readonly gateway?: Gateway | undefined;
  /** Counts what the agent uses, and can stop it. */
  readonly spending?: Spending | undefined;
  /** Missing where a sandbox holds the commands. */
  readonly permission?: Permission | undefined;
  /** What earlier sessions learned. Missing for an agent with one small task. */
  readonly memory?: string;
  /** Other models that the session needs later, for the jobs of a flow. */
  readonly later?: readonly string[];
}

export { Spending } from './spending.ts';

export interface OpenedPi {
  readonly pi: AgentSession;
  readonly route: Route;
}

/** Starts Pi with the providers of one model. Nothing else of the developer's own Pi is used. */
export async function openPi(options: PiOptions): Promise<OpenedPi> {
  const route = await openRoute(options, options.later ?? []);
  const plugins = await loadPlugins(route, options);
  const session = await startPi(plugins, options, route.longest);
  try {
    await session.bindExtensions({});
    const reason = await route.connect(session, plugins.problems);
    const { account = null, model } = route.ways.current;
    if (account !== null || reason !== '') {
      options.onEvent({ account, name: session.model?.name ?? model, reason, type: 'model_used' });
    }
    return { pi: session, route };
  } catch (error) {
    session.dispose();
    throw error;
  }
}

/** Pi tells its plugins only about the end of a session that it replaces, so Udon tells the rest. */
export async function closePi(session: AgentSession): Promise<void> {
  await session.extensionRunner.emit({ reason: 'quit', type: 'session_shutdown' });
  session.dispose();
}

export type StartOptions = Omit<PiOptions, 'later' | 'model' | 'project' | 'providers'>;

async function startPi(
  plugins: ModelExtensions,
  options: StartOptions,
  ways = 1,
): Promise<AgentSession> {
  const piHome = await openPiHome(options.home);
  // Extensions of Pi find their own files through this variable.
  Bun.env['PI_CODING_AGENT_DIR'] = piHome;
  // The settings of a repository can name commands and packages, and Pi would run them at the start.
  const settingsManager = SettingsManager.create(options.repo, piHome, {
    projectTrusted: false,
  });
  // It reads the settings again, so all that Udon changes in them comes after it.
  const guard = new CallGuard(options);
  const resourceLoader = await loadResources(plugins, settingsManager, {
    ...options,
    guard,
    piHome,
  });
  // Pi has no model yet at its start, and without this it would keep the thoughts off for good.
  const defaultThinkingLevel =
    options.thinking ?? settingsManager.getDefaultThinkingLevel() ?? THINKING_LEVEL;
  // Each change of the way counts as one more try.
  const { maxRetries } = settingsManager.getRetrySettings();
  settingsManager.applyOverrides({
    defaultThinkingLevel,
    retry: { maxRetries: maxRetries + ways - 1 },
  });
  const { session } = await createAgentSession({
    agentDir: piHome,
    customTools: [...options.tools],
    cwd: options.folder,
    modelRuntime: await openRuntime(piHome),
    resourceLoader,
    sessionManager: options.conversation,
    settingsManager,
  });
  guard.connect(session);
  options.spending?.follow(session);
  return session;
}

export interface PluginModel {
  readonly id: string;
  readonly name: string;
  readonly source: string;
}

/**
 * The models of a plugin exist only after Pi has loaded it. A plugin that cannot load has none.
 */
export async function listPluginModels(
  plugin: ModelProvider,
  home: string,
): Promise<readonly PluginModel[]> {
  try {
    const session = await startPi(await plugin.load(home), {
      conversation: SessionManager.inMemory(home),
      folder: home,
      home,
      onEvent: () => {
        // Nobody talks to this session.
      },
      repo: home,
      tools: [],
    });
    // A plugin can wait for the start of a session before it names its models.
    await session.bindExtensions({});
    const models = session.modelRuntime.getModels(plugin.piName);
    await closePi(session);
    return models.map(({ id, name }) => ({
      id: `${plugin.name}/${id}`,
      name,
      source: plugin.title,
    }));
  } catch {
    return [];
  }
}
