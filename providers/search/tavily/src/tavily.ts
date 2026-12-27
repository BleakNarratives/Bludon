import type { SearchProvider } from '@udon/provider-api';
import { createSearchProvider } from '@udon/search-service';
import { z } from 'zod';

const RESULTS = 6;

const found = z.object({
  results: z.array(
    z.object({
      content: z.string(),
      publishedDate: z.string().nullish(),
      title: z.string().nullish(),
      url: z.string(),
    }),
  ),
});
const pages = z.object({
  results: z.array(
    z.object({ publishedDate: z.string().nullish(), rawContent: z.string(), url: z.string() }),
  ),
});

/**
 * Searches with Tavily, and with the key of the developer. The package `@tavily/core` is not here,
 * because it brings a second HTTP client for two calls.
 */
export function createTavilySearch(
  home: string,
  address = 'https://api.tavily.com',
): SearchProvider {
  return createSearchProvider(home, {
    about: 'Finds and reads pages for the agent. Its questions go to Tavily.',
    authorize: (key) => ({ authorization: `Bearer ${key}` }),
    isSnakeCase: true,
    name: 'tavily',
    read: async (ask, urls) => {
      const { results } = await ask({
        body: { includePublishedDate: true, urls },
        shape: pages,
        url: `${address}/extract`,
      });
      return results.map(({ publishedDate, rawContent, url }) => ({
        publishedAt: publishedDate ?? undefined,
        text: rawContent,
        title: url,
        url,
      }));
    },
    search: async (ask, { query, since, sites = [] }) => {
      const { results } = await ask({
        body: {
          includePublishedDate: true,
          maxResults: RESULTS,
          query,
          ...(sites.length > 0 && { includeDomains: sites }),
          // Without the filter, Tavily also gives pages whose day it does not know.
          ...(since !== undefined && { filterByPublishedDate: true, startDate: since }),
        },
        shape: found,
        url: `${address}/search`,
      });
      return results.map(({ content, publishedDate, title, url }) => ({
        publishedAt: publishedDate ?? undefined,
        text: content,
        title: title ?? url,
        url,
      }));
    },
    title: 'Tavily',
    // It costs nothing.
    tryKey: async (ask) => ask({ shape: z.object({}), url: `${address}/usage` }),
  });
}
