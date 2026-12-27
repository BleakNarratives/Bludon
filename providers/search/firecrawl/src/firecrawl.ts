import type { SearchProvider } from '@udon/provider-api';
import { createSearchProvider, readEach } from '@udon/search-service';
import { z } from 'zod';

const RESULTS = 6;

const found = z.object({
  data: z.object({
    web: z
      .array(
        z.object({
          description: z.string().nullish(),
          title: z.string().nullish(),
          url: z.string(),
        }),
      )
      .default([]),
  }),
});
/** A page can name its title several times. */
const names = z.union([z.string(), z.array(z.string())]);
const page = z.object({
  data: z.object({
    markdown: z.string(),
    metadata: z.object({ title: names.nullish() }).nullish(),
  }),
});

/**
 * Searches with Firecrawl, and with the key of the developer. The package `firecrawl` is not here,
 * because it brings a second HTTP client for two calls.
 */
export function createFirecrawlSearch(
  home: string,
  address = 'https://api.firecrawl.dev',
): SearchProvider {
  return createSearchProvider(home, {
    about: 'Finds and reads pages for the agent. Its questions go to Firecrawl.',
    authorize: (key) => ({ authorization: `Bearer ${key}` }),
    name: 'firecrawl',
    read: async (ask, urls) =>
      readEach(urls, async (url) => {
        const { data } = await ask({
          body: { formats: ['markdown'], url },
          shape: page,
          url: `${address}/v2/scrape`,
        });
        const [title = url] = [data.metadata?.title ?? []].flat();
        return { text: data.markdown, title, url };
      }),
    search: async (ask, { query, since, sites = [] }) => {
      const { data } = await ask({
        body: {
          limit: RESULTS,
          query,
          ...(sites.length > 0 && { includeDomains: sites }),
          ...(since !== undefined && { date: { from: since } }),
        },
        shape: found,
        url: `${address}/v2/search`,
      });
      return data.web.map(({ description, title, url }) => ({
        text: description ?? '',
        title: title ?? url,
        url,
      }));
    },
    title: 'Firecrawl',
    // It costs nothing.
    tryKey: async (ask) => ask({ shape: z.object({}), url: `${address}/v2/team/credit-usage` }),
  });
}
