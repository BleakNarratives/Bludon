import camelcaseKeys from 'camelcase-keys';
import snakecaseKeys from 'snakecase-keys';
import { z } from 'zod';

const TIMEOUT_MS = 60_000;
/** Other names are data, for example the address of a page. */
const NO_SNAKE = /[^a-z_]/u;

export interface Question<Answer> {
  readonly url: string;
  /** Without one, the question is a GET. */
  readonly body?: Readonly<Record<string, unknown>>;
  /** What Udon needs of the answer. */
  readonly shape: z.ZodType<Answer>;
}

/** Asks the service with the key of the developer. */
export type Ask = <Answer>(question: Question<Answer>) => Promise<Answer>;

export interface Caller {
  /** The name of the service for people. */
  readonly title: string;
  readonly key: string;
  /** The headers that show the key. */
  readonly authorize: (key: string) => Readonly<Record<string, string>>;
  /** The API writes `max_results`, and our code `maxResults`. */
  readonly isSnakeCase: boolean;
}

/** Each service puts its reason in one of these places. */
const reason = z.string().min(1);
const problem = z.union([
  z.object({ error: reason }).transform(({ error }) => error),
  z.object({ error: z.object({ message: reason }) }).transform(({ error }) => error.message),
  z.object({ error: z.object({ detail: reason }) }).transform(({ error }) => error.detail),
  z.object({ detail: z.object({ error: reason }) }).transform(({ detail }) => detail.error),
  z.object({ message: reason }).transform(({ message }) => message),
]);

export function createAsk(caller: Caller, signal?: AbortSignal): Ask {
  const { isSnakeCase, key, title } = caller;
  return async ({ body, shape, url }) => {
    const { isGood, status, text } = await send(caller, { body, url }, signal);
    const content = parse(text);
    if (!isGood) {
      // Some services repeat the key in their answer.
      const why = (problem.safeParse(content).data ?? 'no reason').replaceAll(key, '[your key]');
      throw new Error(`${title} said ${status}: ${why}`);
    }
    const answer = shape.safeParse(isSnakeCase ? toCamelCase(content) : content);
    if (!answer.success) {
      throw new Error(`${title} gave an answer that Udon does not understand.`);
    }
    return answer.data;
  };
}

async function send(
  { authorize, isSnakeCase, key, title }: Caller,
  { body, url }: { readonly body: Question<unknown>['body']; readonly url: string },
  signal: AbortSignal | undefined,
): Promise<{ readonly isGood: boolean; readonly status: number; readonly text: string }> {
  const limit = AbortSignal.timeout(TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      headers: { ...authorize(key), 'content-type': 'application/json' },
      // Another address must not get the key.
      redirect: 'error',
      signal: signal === undefined ? limit : AbortSignal.any([signal, limit]),
      ...(body !== undefined && {
        body: JSON.stringify(isSnakeCase ? snakecaseKeys(body) : body),
        method: 'POST',
      }),
    });
    return { isGood: response.ok, status: response.status, text: await response.text() };
  } catch (error) {
    signal?.throwIfAborted();
    const why = error instanceof Error ? error.message : String(error);
    throw new Error(`${title} did not answer: ${why}`, { cause: error });
  }
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function toCamelCase(content: unknown): unknown {
  const { data } = z.record(z.string(), z.unknown()).safeParse(content);
  return data === undefined ? content : camelcaseKeys(data, { deep: true, exclude: [NO_SNAKE] });
}
