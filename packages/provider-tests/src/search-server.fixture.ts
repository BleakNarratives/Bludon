import { z } from 'zod';

export interface KnownPage {
  readonly day: string;
  readonly text: string;
  readonly title: string;
  readonly url: string;
}

/** The whole internet of the tests. */
const INTERNET: readonly KnownPage[] = [
  { day: '2026-12-20', text: 'Bun is new.', title: 'New', url: 'https://bun.sh/new' },
  { day: '2020-01-02', text: 'Bun is old.', title: 'Old', url: 'https://bun.sh/old' },
  { day: '2026-12-21', text: 'Others are new.', title: 'Other', url: 'https://other.example/new' },
];
const record = z.record(z.string(), z.unknown());
const words = z.array(z.string()).default([]);

/** What the server got. */
export interface Asked {
  /** What is there in the body, for example `advanced_settings.max_results`. */
  readonly get: (place: string) => unknown;
  /** The words of a question that start so, without this start. */
  readonly getWords: (place: string, before: string) => string[];
  /** The pages that fit. Each API has its own words for the limits. */
  readonly find: (limits: { readonly since?: unknown; readonly sites?: unknown }) => KnownPage[];
  /** The pages with these addresses. */
  readonly open: (urls: unknown) => KnownPage[];
}

/** How the server speaks, from the documentation of the service. */
export interface SearchScript {
  readonly answers: readonly (readonly [path: string, answer: (asked: Asked) => unknown])[];
  /** The header with the key, and what stands before the key. */
  readonly header: readonly [name: string, before: string];
  /** What it says about a wrong key. */
  readonly refusal: { readonly body: unknown; readonly status: number };
}

export interface SearchServer extends AsyncDisposable {
  readonly address: string;
}

export const GOOD_KEY = 'a-good-key';

/** A server that knows a few pages, takes one key, and speaks as the service does. */
export function startSearchServer({
  answers,
  header: [name, before],
  refusal,
}: SearchScript): SearchServer {
  const server = Bun.serve({
    fetch: async (request) => {
      if (request.headers.get(name) !== `${before}${GOOD_KEY}`) {
        return Response.json(refusal.body, { status: refusal.status });
      }
      const { pathname } = new URL(request.url);
      const [, answer] = answers.find(([place]) => place === pathname) ?? [];
      const body: unknown = request.method === 'GET' ? {} : await request.json();
      const said = answer?.(readBody(body));
      return said === undefined
        ? Response.json({ error: 'Nobody can read this.' }, { status: 404 })
        : Response.json(said);
    },
    port: 0,
  });
  return { address: server.url.origin, [Symbol.asyncDispose]: async () => server.stop(true) };
}

function readBody(body: unknown): Asked {
  const get: Asked['get'] = (place) => {
    let found = body;
    for (const part of place.split('.')) {
      found = record.safeParse(found).data?.[part];
    }
    return found;
  };
  return {
    find: ({ since, sites }) => {
      const wanted = words.parse(sites);
      const first = z.string().default('').parse(since);
      return INTERNET.filter(
        ({ day, url }) =>
          day >= first && (wanted.length === 0 || wanted.includes(new URL(url).hostname)),
      );
    },
    get,
    getWords: (place, before) =>
      z
        .string()
        .parse(get(place))
        .split(' ')
        .filter((word) => word.startsWith(before))
        .map((word) => word.slice(before.length)),
    open: (urls) => {
      const wanted = words.parse(urls);
      return INTERNET.filter(({ url }) => wanted.includes(url));
    },
  };
}
