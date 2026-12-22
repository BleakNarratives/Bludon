import path from "node:path";

import {
  createAgentSession,
  DefaultResourceLoader,
  SettingsManager,
} from "@earendil-works/pi-coding-agent";
import type { AgentSession, defineTool, SessionManager } from "@earendil-works/pi-coding-agent";
import type { ModelProvider } from "@udon/provider-api";

import { SYSTEM_PROMPT } from "./prompt.ts";

export interface PiOptions {
  readonly home: string;
  /** The folder that Pi and its extensions use for their own files. */
  readonly piHome: string;
  readonly repo: string;
  readonly conversation: SessionManager;
  readonly model: string;
  readonly providers: readonly ModelProvider[];
  /** They take the place of Pi's tools with the same name. */
  readonly tools: readonly ReturnType<typeof defineTool>[];
}

/** Starts Pi with one model provider. Nothing else of the developer's own Pi is used. */
export async function openPi(options: PiOptions): Promise<AgentSession> {
  const { provider, modelId } = findProvider(options.model, options.providers);
  // Extensions of Pi find their own files through this variable.
  Bun.env["PI_CODING_AGENT_DIR"] = options.piHome;
  // The settings of a repository can name commands and packages, and Pi would run them at the start.
  const settingsManager = SettingsManager.create(options.repo, options.piHome, {
    projectTrusted: false,
  });
  const { session } = await createAgentSession({
    agentDir: options.piHome,
    customTools: [...options.tools],
    cwd: options.repo,
    resourceLoader: await loadProvider(provider, settingsManager, options),
    sessionManager: options.conversation,
    settingsManager,
  });
  try {
    await session.bindExtensions({});
    await selectModel(session, provider, modelId);
    return session;
  } catch (error) {
    session.dispose();
    throw error;
  }
}

function findProvider(
  model: string,
  providers: readonly ModelProvider[],
): { readonly provider: ModelProvider; readonly modelId: string } {
  const slash = model.indexOf("/");
  const name = model.slice(0, Math.max(slash, 0));
  const provider = providers.find((candidate) => candidate.name === name);
  if (provider === undefined) {
    const known = providers.map((candidate) => candidate.name).join(", ");
    throw new Error(`"${model}" does not start with a known provider. Known: ${known}.`);
  }
  return { modelId: model.slice(slash + 1), provider };
}

async function loadProvider(
  provider: ModelProvider,
  settingsManager: SettingsManager,
  { home, piHome, repo }: PiOptions,
): Promise<DefaultResourceLoader> {
  const { factories, paths } = await provider.load(home);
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
    throw new Error(`Could not load the model provider "${provider.name}": ${problem.error}`);
  }
  return loader;
}

async function selectModel(
  session: AgentSession,
  provider: ModelProvider,
  modelId: string,
): Promise<void> {
  const model = session.modelRuntime.getModel(provider.piName, modelId);
  if (model === undefined) {
    const known = session.modelRuntime.getModels(provider.piName).map((entry) => entry.id);
    throw new Error(`"${provider.name}" has no model "${modelId}". It has: ${known.join(", ")}.`);
  }
  await session.setModel(model);
}
