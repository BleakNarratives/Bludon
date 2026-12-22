import type { Api, Model } from "@earendil-works/pi-ai";
import type { AgentSession } from "@earendil-works/pi-coding-agent";

import { readText } from "./translate.ts";

const TIMEOUT_MS = 20_000;

/** Small models have one of these words in their name. */
const SMALL = /(?:^|-)(?:flash|haiku|luna|mini|nano)(?:-|$)/u;
/** Other ways to run the same model. They wait longer, or not every account has them. */
const VARIANT = /batch|spot|flex|:/u;

export interface SmallQuestion {
  readonly systemPrompt: string;
  readonly content: string;
  readonly signal: AbortSignal;
}

/**
 * Asks a small model something about the session. The conversation does not get it.
 * Gives nothing after a failure, because the developer can work without this answer.
 */
export async function askSmallModel(
  pi: AgentSession,
  { content, signal, systemPrompt }: SmallQuestion,
): Promise<string | undefined> {
  const { modelRuntime: runtime } = pi;
  const model: Model<Api> | undefined = pi.model;
  if (model === undefined) {
    return undefined;
  }
  try {
    const answer = await runtime.completeSimple(
      chooseSmallModel(model, await runtime.getAvailable(model.provider)),
      { messages: [{ content, role: "user", timestamp: Date.now() }], systemPrompt },
      // Without a cache, the Claude bridge keeps this call out of the conversation.
      {
        cacheRetention: "none",
        signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
      },
    );
    return answer.stopReason === "stop" ? readText(answer) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The cheapest small model of the same provider and the same maker, so the text goes to nobody new.
 * The model of the session does the job when there is none.
 */
function chooseSmallModel(own: Model<Api>, models: readonly Model<Api>[]): Model<Api> {
  const maker = readMaker(own);
  const [cheapest = own] = models
    .filter(
      (model) => readMaker(model) === maker && SMALL.test(model.id) && !VARIANT.test(model.id),
    )
    .toSorted((one, other) => one.cost.output - other.cost.output);
  return cheapest;
}

/** `claude` for `claude-opus-5-6`, and `openai/gpt` for `openai/gpt-6`. */
function readMaker({ id }: Model<Api>): string | undefined {
  return id.split("-", 1)[0];
}
