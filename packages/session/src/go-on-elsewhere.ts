import { isRetryableAssistantError } from '@earendil-works/pi-ai/compat';
import type {
  ExtensionAPI,
  ExtensionContext,
  ExtensionFactory,
  MessageEndEvent,
} from '@earendil-works/pi-coding-agent';
import type { UdonEvent } from '@udon/events';

import { GOES_ON, readProblem, readRejection, showTime } from './limit-problem.ts';
import type { Rejection } from './limit-problem.ts';
import type { Route } from './route.ts';
import { blockWay, describeWay, readModelId } from './ways.ts';
import type { Way, Ways } from './ways.ts';

type Changed = { readonly message: MessageEndEvent['message'] } | undefined;

class Guide {
  /** What the provider said with the last answer. */
  public rejection: Rejection | undefined;
  readonly #pi: ExtensionAPI;
  readonly #route: Route;
  readonly #onEvent: (event: UdonEvent) => void;
  #way: Way | undefined;
  /** The ways of the last answer. Each job of a flow can have its own. */
  #before: Ways;

  public constructor(pi: ExtensionAPI, route: Route, onEvent: (event: UdonEvent) => void) {
    this.#pi = pi;
    this.#route = route;
    this.#before = route.ways;
    this.#onEvent = onEvent;
  }

  get #ways(): Ways {
    return this.#route.ways;
  }

  /** Another job can have another model. Or a limit has ended, and an earlier way is free again. */
  public async goBack(context: ExtensionContext): Promise<void> {
    const { notice, ways } = this.#route;
    const { current } = ways;
    this.#way ??= current;
    if (ways !== this.#before) {
      this.#before = ways;
      await this.#move(context, notice);
    } else if (current !== this.#way) {
      await this.#move(context, `Udon goes on with ${describeWay(current)}.`);
    }
  }

  public async read(
    message: MessageEndEvent['message'],
    context: ExtensionContext,
  ): Promise<Changed> {
    const { rejection } = this;
    const way = this.#way ?? this.#ways.current;
    if (message.role !== 'assistant') {
      return undefined;
    }
    this.rejection = undefined;
    const isError = message.stopReason === 'error';
    const isShort = isError && rejection === undefined && isRetryableAssistantError(message);
    const problem = isShort
      ? undefined
      : readProblem(way, isError ? message.errorMessage : undefined, rejection);
    if (problem === undefined) {
      return undefined;
    }
    blockWay(way, problem.until, problem.isAccount);
    const { current, freeAt } = this.#ways;
    if (freeAt === undefined) {
      await this.#move(
        context,
        `${problem.text} Udon goes on with ${describeWay(current)}, which gets the whole conversation.`,
      );
      return isError ? { message: { ...message, errorMessage: GOES_ON } } : undefined;
    }
    // An answer above the limit is still an answer.
    return isError
      ? {
          message: {
            ...message,
            errorMessage: `${problem.text} Nothing else is free. Send a message after ${showTime(freeAt)}, and the work goes on.`,
          },
        }
      : undefined;
  }

  async #move({ modelRegistry }: ExtensionContext, reason: string): Promise<void> {
    const way = this.#ways.use();
    const piName = this.#ways.findPlugin(way.provider)?.piName ?? way.provider;
    const model = modelRegistry
      .getAll()
      .find(({ id, provider }) => provider === piName && id === readModelId(way));
    if (model !== undefined && way.model !== this.#way?.model) {
      await this.#pi.setModel(model);
    }
    this.#way = way;
    this.#onEvent({
      account: way.account ?? null,
      name: model?.name ?? way.model,
      reason,
      type: 'model_used',
    });
  }
}

/**
 * Goes on with the next account or model when one reaches its limit. Pi repeats a request after a
 * short problem, and keeps the failed answer from the model. A limit is no short problem, so Udon
 * changes the way first, and then lets Pi repeat the request.
 */
export function goOnElsewhere(route: Route, onEvent: (event: UdonEvent) => void): ExtensionFactory {
  return (pi) => {
    const guide = new Guide(pi, route, onEvent);
    pi.on('before_agent_start', async (...[, context]) => guide.goBack(context));
    pi.on('after_provider_response', ({ headers }) => {
      guide.rejection = readRejection(headers);
    });
    pi.on('message_end', async ({ message }, context) => guide.read(message, context));
  };
}
