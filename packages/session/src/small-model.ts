import type { Api, Model } from '@earendil-works/pi-ai';
import type { AgentSession } from '@earendil-works/pi-coding-agent';
import type { ModelProvider } from '@udon/provider-api';

import { askModel } from './ask-model.ts';
import type { ModelQuestion } from './ask-model.ts';

const TIMEOUT_MS = 20_000;

/** Small models have one of these words in their name. */
const SMALL = /(?:^|-)(?:flash|haiku|luna|mini|nano)(?:-|$)/u;
/** Other ways to run the same model. They wait longer, or not every account has them. */
const VARIANT = /batch|spot|flex|:/u;

/** The id has no provider in front. */
export function isSmallModel(id: string): boolean {
  return SMALL.test(id) && !VARIANT.test(id);
}

/** Asks a small model something about the session, as `askModel` does. */
export async function askSmallModel(
  pi: AgentSession,
  question: Omit<ModelQuestion, 'timeoutMs'> & Partial<Pick<ModelQuestion, 'timeoutMs'>>,
): Promise<string | undefined> {
  const model = await findSmallModel(pi);
  return model === undefined
    ? undefined
    : askModel(pi, model, { timeoutMs: TIMEOUT_MS, ...question });
}

/** Gives nothing when the session has no model. */
export async function findSmallModel(pi: AgentSession): Promise<Model<Api> | undefined> {
  const model: Model<Api> | undefined = pi.model;
  if (model === undefined) {
    return undefined;
  }
  const models = await pi.modelRuntime.getAvailable(model.provider).catch(() => []);
  return chooseSmallModel(model, models);
}

/** The name as the settings write it, with our name of the provider in front. */
export function writeModelName(
  providers: readonly ModelProvider[],
  { id, provider }: Model<Api>,
): string {
  return `${providers.find(({ piName }) => piName === provider)?.name ?? provider}/${id}`;
}

/**
 * The cheapest small model of the same provider and the same maker, so the text goes to nobody new.
 * The model of the session does the job when there is none.
 */
function chooseSmallModel(own: Model<Api>, models: readonly Model<Api>[]): Model<Api> {
  const maker = readMaker(own);
  const [cheapest = own] = models
    .filter((model) => readMaker(model) === maker && isSmallModel(model.id))
    .toSorted((one, other) => one.cost.output - other.cost.output);
  return cheapest;
}

/** `claude` for `claude-opus-5-6`, and `openai/gpt` for `openai/gpt-6`. */
function readMaker({ id }: Model<Api>): string | undefined {
  return id.split('-', 1)[0];
}
