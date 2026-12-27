import type { SearchProvider, WebPage } from '@udon/provider-api';
import { createSearchProvider } from '@udon/search-service';
import { z } from 'zod';

const RESULTS = 6;
const MAX_PAGE_CHARS = 12_000;
/** The other modes cost five times as much, or know only two languages. */
const MODE = 'fast';

const shape = z.object({
  results: z.array(
    z.object({
      excerpts: z.array(z.string()),
      fullContent: z.string().nullish(),
      publishDate: z.string().nullish(),
      title: z.string().nullish(),
      url: z.string(),
    }),
  ),
});

/**
 * Searches with Parallel, and with the key of the developer. The package `parallel-web` is not here,
 * because two calls with `fetch` do the same.
 */
export function createParallelSearch(
  home: string,
  address = 'https://api.parallel.ai',
): SearchProvider {
  return createSearchProvider(home, {
    about: 'Finds and reads pages for the agent. Its questions go to Parallel.',
    authorize: (key) => ({ 'x-api-key': key }),
    isSnakeCase: true,
    name: 'parallel',
    read: async (ask, urls) => {
      const settings = { fullContent: { maxCharsPerResult: MAX_PAGE_CHARS } };
      return readPages(
        await ask({
          body: { advancedSettings: settings, urls },
          shape,
          url: `${address}/v1/extract`,
        }),
      );
    },
    search: async (ask, { query, since, sites = [] }) => {
      const policy = {
        ...(since !== undefined && { afterDate: since }),
        ...(sites.length > 0 && { includeDomains: sites }),
      };
      return readPages(
        await ask({
          body: {
            advancedSettings: { maxResults: RESULTS, sourcePolicy: policy },
            mode: MODE,
            searchQueries: [query],
          },
          shape,
          url: `${address}/v1/search`,
        }),
      );
    },
    title: 'Parallel',
    // Parallel has no call that only looks at the key, so this is the smallest search.
    tryKey: async (ask) =>
      ask({
        body: { advancedSettings: { maxResults: 1 }, mode: MODE, searchQueries: ['parallel'] },
        shape,
        url: `${address}/v1/search`,
      }),
  });
}

function readPages({ results }: z.infer<typeof shape>): readonly WebPage[] {
  return results.map(({ excerpts, fullContent, publishDate, title, url }) => ({
    publishedAt: publishDate ?? undefined,
    text: fullContent ?? excerpts.join('\n[…]\n'),
    title: title ?? url,
    url,
  }));
}
