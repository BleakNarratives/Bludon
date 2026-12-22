import path from "node:path";

import { z } from "zod";

const APIS = { anthropic: "anthropic-messages", openai: "openai-completions" } as const;
const TIMEOUT_MS = 15_000;

export interface Endpoint {
  /** The name that the developer gives to it. */
  readonly id: string;
  readonly url: string;
  readonly api: keyof typeof APIS;
  /** Udon asks the address for its models when this is empty. */
  readonly models: readonly string[];
}

const modelsFile = z.looseObject({
  providers: z.record(z.string(), z.looseObject({})).default({}),
});

const modelList = z.object({ data: z.array(z.looseObject({ id: z.string() })) });
/** Servers name the size of the context in different ways. */
const CONTEXT_KEYS = ["context_length", "max_model_len", "max_input_tokens"] as const;

interface FoundModel {
  readonly id: string;
  readonly contextWindow?: number | undefined;
}

/** Writes the address into the model list of Pi. The key does not go into this file. */
export async function addEndpoint(
  piHome: string,
  endpoint: Endpoint,
  key: string,
): Promise<readonly string[]> {
  if (!/^[a-z0-9][a-z0-9._-]*$/u.test(endpoint.id)) {
    throw new Error(
      `"${endpoint.id}" is not a good name. Use small letters, digits, ".", "_", "-".`,
    );
  }
  // The Anthropic API adds /v1 itself, and people copy addresses with it.
  const trimmed = endpoint.url.replace(/\/+$/u, "");
  const baseUrl = endpoint.api === "anthropic" ? trimmed.replace(/\/v1$/u, "") : trimmed;
  if (!/^https?:$/u.test(URL.parse(baseUrl)?.protocol ?? "")) {
    throw new Error(`"${endpoint.url}" is not an address that starts with http:// or https://.`);
  }
  const models: readonly FoundModel[] =
    endpoint.models.length > 0
      ? endpoint.models.map((id) => ({ id }))
      : await askForModels(endpoint.api, baseUrl, key);
  const content = await readModelsFile(piHome);
  content.providers[endpoint.id] = {
    api: APIS[endpoint.api],
    baseUrl,
    models,
    // Pi hides models without a key, and a local server often needs none.
    ...(key === "" && { apiKey: "none" }),
  };
  await writeModelsFile(piHome, content);
  return models.map(({ id }) => id);
}

export async function removeEndpoint(piHome: string, id: string): Promise<void> {
  const content = await readModelsFile(piHome);
  if (Reflect.deleteProperty(content.providers, id)) {
    await writeModelsFile(piHome, content);
  }
}

async function askForModels(
  api: Endpoint["api"],
  baseUrl: string,
  key: string,
): Promise<readonly FoundModel[]> {
  const address = `${baseUrl}${api === "anthropic" ? "/v1" : ""}/models`;
  const headers =
    api === "anthropic"
      ? { "anthropic-version": "2023-06-01", "x-api-key": key }
      : { authorization: `Bearer ${key}` };
  const help = "Check the address and the key, or name the models with --model.";
  let answer: unknown;
  try {
    const response = await fetch(address, {
      headers: key === "" ? {} : headers,
      // The key is only for this address, not for one that the server names.
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`status ${response.status}`);
    }
    answer = await response.json();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`${address} gave no list of models (${reason}). ${help}`, { cause: error });
  }
  const list = modelList.safeParse(answer);
  if (!list.success || list.data.data.length === 0) {
    throw new Error(`${address} gave no list of models. ${help}`);
  }
  return list.data.data.map((model) => ({
    contextWindow: CONTEXT_KEYS.map((name) => model[name]).find((size) => typeof size === "number"),
    id: model.id,
  }));
}

async function readModelsFile(piHome: string): Promise<z.infer<typeof modelsFile>> {
  const file = findModelsFile(piHome);
  return modelsFile.parse((await file.exists()) ? await file.json() : {});
}

async function writeModelsFile(piHome: string, content: unknown): Promise<void> {
  await findModelsFile(piHome).write(`${JSON.stringify(content, null, "  ")}\n`);
}

function findModelsFile(piHome: string): Bun.BunFile {
  return Bun.file(path.join(piHome, "models.json"));
}
