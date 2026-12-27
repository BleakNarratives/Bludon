import { chmod, rm } from 'node:fs/promises';
import path from 'node:path';

import type { SearchProvider, WebPage } from '@udon/provider-api';
import { z } from 'zod';

const ADDRESS = 'https://api.exa.ai';
/** Only the developer can read it. */
const PRIVATE = 0o600;
const RESULTS = 6;
const MAX_PAGE_CHARS = 12_000;
const TIMEOUT_MS = 60_000;

const answer = z.object({
  results: z.array(
    z.object({
      highlights: z.array(z.string()).nullish(),
      publishedDate: z.string().nullish(),
      text: z.string().nullish(),
      title: z.string().nullish(),
      url: z.string(),
    }),
  ),
});
const problem = z.object({ error: z.string() });

type Ask = (
  call: 'contents' | 'search',
  body: Readonly<Record<string, unknown>>,
  signal?: AbortSignal,
) => Promise<readonly WebPage[]>;

/**
 * Searches with Exa, and with the key of the developer. The package `exa-js` is not here, because
 * its types bring those of a browser into all of Udon.
 */
export function createExaSearch(home: string): SearchProvider {
  const file = path.join(home, 'exa.key');
  const ask: Ask = async (call, body, signal) => {
    if (!(await Bun.file(file).exists())) {
      throw new Error('Udon has no key for Exa. The developer saves one with: udon login exa');
    }
    const key = await Bun.file(file).text();
    return askExa(key.trim())(call, body, signal);
  };
  return {
    about: 'Finds pages for the agent. Its questions go to Exa.',
    account: {
      connect: async (key) => {
        const wanted = key.trim();
        if (wanted === '') {
          throw new Error('The key is empty.');
        }
        // Exa has no call that only looks at the key, so this is the smallest search.
        await askExa(wanted)('search', { numResults: 1, query: 'exa' });
        await Bun.write(file, wanted, { mode: PRIVATE });
        // The mode counts only for a new file.
        await chmod(file, PRIVATE);
      },
      disconnect: async () => {
        await rm(file, { force: true });
      },
    },
    check: async () => ({ state: (await Bun.file(file).exists()) ? 'ready' : 'unconnected' }),
    name: 'exa',
    read: async (urls, signal) =>
      ask('contents', { text: { maxCharacters: MAX_PAGE_CHARS }, urls }, signal),
    search: async ({ query, since, sites = [] }, signal) =>
      ask(
        'search',
        {
          contents: { highlights: true },
          numResults: RESULTS,
          query,
          ...(sites.length > 0 && { includeDomains: sites }),
          ...(since !== undefined && { startPublishedDate: since }),
        },
        signal,
      ),
    title: 'Exa',
  };
}

function askExa(key: string): Ask {
  return async (call, body, signal) => {
    const limit = AbortSignal.timeout(TIMEOUT_MS);
    const response = await fetch(`${ADDRESS}/${call}`, {
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json', 'x-api-key': key },
      method: 'POST',
      signal: signal === undefined ? limit : AbortSignal.any([signal, limit]),
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`Exa said ${response.status}: ${readProblem(text)}`);
    }
    const { results } = answer.parse(JSON.parse(text));
    return results.map(({ highlights, publishedDate, text: page, title, url }) => ({
      publishedAt: publishedDate ?? undefined,
      text: page ?? (highlights ?? []).join('\n[…]\n'),
      title: title ?? url,
      url,
    }));
  };
}

function readProblem(text: string): string {
  try {
    return problem.parse(JSON.parse(text)).error;
  } catch {
    return 'no reason';
  }
}
