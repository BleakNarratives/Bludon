import path from "node:path";

import {
  createAgentSession,
  DefaultResourceLoader,
  SettingsManager,
} from "@earendil-works/pi-coding-agent";
import type { AgentSession, defineTool, SessionManager } from "@earendil-works/pi-coding-agent";
import type { ModelProvider } from "@udon/provider-api";

import { openPiHome, openRuntime } from "./models.ts";
import { SYSTEM_PROMPT } from "./prompt.ts";

export interface PiOptions {
  readonly home: string;
  readonly repo: string;
  readonly conversation: SessionManager;
  readonly model: string;
  readonly providers: readonly ModelProvider[];
  /** They take the place of Pi's tools with the same name. */
  readonly tools: readonly ReturnType<typeof defineTool>[];
}

/** Starts Pi with one model provider. Nothing else of the developer's own Pi is used. */
export async function openPi(options: PiOptions): Promise<AgentSession> {
  const chosen = chooseModel(options.model, options.providers);
  const piHome = await openPiHome(options.home);
  // Extensions of Pi find their own files through this variable.
  Bun.env["PI_CODING_AGENT_DIR"] = piHome;
  // The settings of a repository can name commands and packages, and Pi would run them at the start.
  const settingsManager = SettingsManager.create(options.repo, piHome, {
    projectTrusted: false,
  });
  const { session } = await createAgentSession({
    agentDir: piHome,
    customTools: [...options.tools],
    cwd: options.repo,
    modelRuntime: await openRuntime(piHome),
    resourceLoader: await loadProvider(chosen.plugin, settingsManager, { ...options, piHome }),
    sessionManager: options.conversation,
    settingsManager,
  });
  try {
    await session.bindExtensions({});
    await selectModel(session, chosen);
    return session;
  } catch (error) {
    session.dispose();
    throw error;
  }
}

interface ChosenModel {
  /** Missing when Pi has the provider itself, or the developer added its address. */
  readonly plugin: ModelProvider | undefined;
  readonly providerName: string;
  readonly modelId: string;
}

function chooseModel(model: string, plugins: readonly ModelProvider[]): ChosenModel {
  const slash = model.indexOf("/");
  if (slash <= 0) {
    throw new Error(`"${model}" is not a model. Write it as <provider>/<model>. See: udon models`);
  }
  const providerName = model.slice(0, slash);
  const plugin = plugins.find(({ name }) => name === providerName);
  return { modelId: model.slice(slash + 1), plugin, providerName };
}

async function loadProvider(
  plugin: ModelProvider | undefined,
  settingsManager: SettingsManager,
  { home, piHome, repo }: PiOptions & { readonly piHome: string },
): Promise<DefaultResourceLoader> {
  const { factories, paths } = (await plugin?.load(home)) ?? { factories: [], paths: [] };
  const loader = new DefaultResourceLoader({
    additionalExtensionPaths: [...paths],
    // Skills are text, like AGENTS.md, so the agent may read those of the repository.
    additionalSkillPaths: [path.join(repo, ".agents", "skills")],
    agentDir: piHome,
    cwd: repo,
    extensionFactories: [...factories],
    // The repository must not add code to Udon through its own `.pi` folder.
    noExtensions: true,
    settingsManager,
    systemPrompt: SYSTEM_PROMPT,
  });
  await loader.reload();
  const [problem] = loader.getExtensions().errors;
  if (problem !== undefined) {
    throw new Error(`Could not load the model provider "${plugin?.name}": ${problem.error}`);
  }
  return loader;
}

async function selectModel(
  session: AgentSession,
  { modelId, plugin, providerName }: ChosenModel,
): Promise<void> {
  const runtime = session.modelRuntime;
  const piName = plugin?.piName ?? providerName;
  if (runtime.getProvider(piName) === undefined) {
    throw new Error(`Udon does not know the provider "${providerName}". See: udon login`);
  }
  const model = runtime.getModel(piName, modelId);
  if (model === undefined) {
    const known = runtime.getModels(piName).map((entry) => entry.id);
    throw new Error(`"${providerName}" has no model "${modelId}". It has: ${known.join(", ")}.`);
  }
  // A plugin knows best if its login works.
  if (plugin === undefined && !runtime.hasConfiguredAuth(piName)) {
    throw new Error(`"${providerName}" is not connected. Run: udon login ${providerName}`);
  }
  await session.setModel(model);
}
