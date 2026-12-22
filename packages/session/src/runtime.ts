import { mkdir } from "node:fs/promises";
import path from "node:path";

import { bedrockProviderModule } from "@earendil-works/pi-ai/bedrock-provider";
import { registerBunOAuthFlows } from "@earendil-works/pi-ai/bun-oauth";
import { setBedrockProviderModule } from "@earendil-works/pi-ai/compat";
import { ModelRuntime } from "@earendil-works/pi-coding-agent";

/** The folder that Pi and its extensions use for their own files. */
export async function openPiHome(home: string): Promise<string> {
  const piHome = path.join(home, "pi");
  await mkdir(piHome, { mode: 0o700, recursive: true });
  return piHome;
}

/** Every use of a model goes through this, so the executable has all that Pi loads late. */
export async function openRuntime(piHome: string): Promise<ModelRuntime> {
  // Pi hides these imports from a compiler, so the executable would miss them.
  registerBunOAuthFlows();
  setBedrockProviderModule(bedrockProviderModule);
  const runtime = await ModelRuntime.create({
    authPath: path.join(piHome, "auth.json"),
    modelsPath: path.join(piHome, "models.json"),
  });
  const problem = runtime.getError();
  if (problem !== undefined) {
    throw new Error(problem);
  }
  return runtime;
}
