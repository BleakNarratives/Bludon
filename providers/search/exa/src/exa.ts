import type { SearchProvider, WebPage } from '@udon/provider-api';
import { createSearchProvider } from '@udon/search-service';
import { z } from 'zod';

const RESULTS = 6;
const MAX_PAGE_CHARS = 12_000;

const shape = z.object({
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

/**
 * Searches with Exa, and with the key of the developer. The package `exa-js` is not here, because
 * its types bring those of a browser into all of Udon.
 */
export function createExaSearch(home: string, address = 'https://api.exa.ai'): SearchProvider {
  return createSearchProvider(home, {
    about: 'Finds pages for the agent. Its questions go to Exa.',
    authorize: (key) => ({ 'x-api-key': key }),
    name: 'exa',
    read: async (ask, urls) => {
      const body = { text: { maxCharacters: MAX_PAGE_CHARS }, urls };
      return readPages(await ask({ body, shape, url: `${address}/contents` }));
    },
    search: async (ask, { query, since, sites = [] }) => {
      const body = {
        contents: { highlights: true },
        numResults: RESULTS,
        query,
        ...(sites.length > 0 && { includeDomains: sites }),
        ...(since !== undefined && { startPublishedDate: since }),
      };
      return readPages(await ask({ body, shape, url: `${address}/search` }));
    },
    title: 'Exa',
    // Exa has no call that only looks at the key, so this is the smallest search.
    tryKey: async (ask) =>
      ask({ body: { numResults: 1, query: 'exa' }, shape, url: `${address}/search` }),
  });
}

function readPages({ results }: z.infer<typeof shape>): readonly WebPage[] {
  return results.map(({ highlights, publishedDate, text, title, url }) => ({
    publishedAt: publishedDate ?? undefined,
    text: text ?? (highlights ?? []).join('\n[…]\n'),
    title: title ?? url,
    url,
  }));
}
