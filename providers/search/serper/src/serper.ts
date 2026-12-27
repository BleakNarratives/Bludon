import type { SearchProvider } from '@udon/provider-api';
import { createSearchProvider, readEach } from '@udon/search-service';
import { z } from 'zod';

const RESULTS = 6;
/** Google sometimes hides the address of a page behind one of its own. */
const HIDDEN = 'https://www.google.com/goto?';

const found = z.object({
  organic: z
    .array(
      z.object({
        date: z.string().optional(),
        link: z.string(),
        snippet: z.string().default(''),
        title: z.string(),
      }),
    )
    .default([]),
});
const page = z.object({
  markdown: z.string().optional(),
  metadata: z.object({ title: z.string().optional() }).optional(),
  text: z.string().default(''),
});

export interface SerperAddresses {
  readonly read: string;
  readonly search: string;
}

const ADDRESSES = { read: 'https://scrape.serper.dev', search: 'https://google.serper.dev' };

/**
 * Searches Google with Serper, and with the key of the developer. The package `serper` is not from
 * Serper, and nobody has changed it since 2023.
 */
export function createSerperSearch(
  home: string,
  addresses: SerperAddresses = ADDRESSES,
): SearchProvider {
  const url = `${addresses.search}/search`;
  return createSearchProvider(home, {
    about: 'Finds pages with Google, and reads them. The questions go to Serper.',
    authorize: (key) => ({ 'x-api-key': key }),
    name: 'serper',
    read: async (ask, urls) =>
      readEach(urls, async (one) => {
        const { markdown, metadata, text } = await ask({
          body: { includeMarkdown: true, url: one },
          shape: page,
          url: addresses.read,
        });
        return { text: markdown ?? text, title: metadata?.title ?? one, url: one };
      }),
    search: async (ask, { query, since, sites = [] }) => {
      // Google takes both as words of the question.
      const day = since === undefined ? '' : `after:${since}`;
      const places = sites.map((site) => `site:${site}`).join(' OR ');
      const question = [query, places, day].filter((part) => part !== '').join(' ');
      const first = await ask({ body: writeQuestion(question), shape: found, url });
      const { organic } = first.organic.some(({ link }) => link.startsWith(HIDDEN))
        ? await ask({ body: first, shape: found, url: `${addresses.search}/resolve` })
        : first;
      return organic.slice(0, RESULTS).map(({ date, link, snippet, title }) => ({
        publishedAt: date,
        text: snippet,
        title,
        url: link,
      }));
    },
    title: 'Serper',
    // Serper names no call that only looks at the key, so this is the smallest search.
    tryKey: async (ask) => ask({ body: writeQuestion('serper'), shape: found, url }),
  });
}

/** Serper gives the question a name of one letter. */
function writeQuestion(question: string): Readonly<Record<string, string>> {
  return Object.fromEntries([['q', question]]);
}
