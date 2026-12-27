import type { SearchProvider } from '@udon/provider-api';
import { createSearchProvider } from '@udon/search-service';
import { z } from 'zod';

const RESULTS = 6;
/** Of each page. Six of them are as much as one page that the agent reads. */
const MAX_TOKENS = 1000;

const found = z.object({
  results: z.array(
    z.object({
      date: z.string().nullish(),
      snippet: z.string(),
      title: z.string(),
      url: z.string(),
    }),
  ),
});
const pages = z.object({
  results: z.array(
    z.object({
      /** Missing when nobody can read the page. */
      markdown: z.string().optional(),
      metadata: z.object({ title: z.string().optional() }).optional(),
      url: z.string(),
    }),
  ),
});

/**
 * Searches with Perplexity, and with the key of the developer. It gives pages, and not the answers
 * that Perplexity writes. The package `@perplexity-ai/perplexity_ai` is not here, because two calls
 * with `fetch` do the same.
 */
export function createPerplexitySearch(
  home: string,
  address = 'https://api.perplexity.ai',
): SearchProvider {
  return createSearchProvider(home, {
    about: 'Finds and reads pages for the agent. Its questions go to Perplexity.',
    authorize: (key) => ({ authorization: `Bearer ${key}` }),
    isSnakeCase: true,
    name: 'perplexity',
    read: async (ask, urls) => {
      const { results } = await ask({ body: { urls }, shape: pages, url: `${address}/v1/context` });
      return results.flatMap(({ markdown, metadata, url }) =>
        markdown === undefined ? [] : [{ text: markdown, title: metadata?.title ?? url, url }],
      );
    },
    search: async (ask, { query, since, sites = [] }) => {
      const { results } = await ask({
        body: {
          maxResults: RESULTS,
          maxTokensPerPage: MAX_TOKENS,
          query,
          ...(sites.length > 0 && { searchDomainFilter: sites }),
          ...(since !== undefined && { searchAfterDateFilter: writeDay(since) }),
        },
        shape: found,
        url: `${address}/search`,
      });
      return results.map(({ date, snippet, title, url }) => ({
        publishedAt: date ?? undefined,
        text: snippet,
        title,
        url,
      }));
    },
    title: 'Perplexity',
    // This is no address, so Perplexity reads nothing and takes no money. It looks at the key first.
    tryKey: async (ask) =>
      ask({ body: { urls: ['udon'] }, shape: pages, url: `${address}/v1/context` }),
  });
}

/** Perplexity wants `12/27/2026`. */
function writeDay(day: string): string {
  const [year, month, date] = day.split('-');
  return [month, date, year].join('/');
}
