import type { SearchProvider } from '@udon/provider-api';
import { createSearchProvider } from '@udon/search-service';
import { z } from 'zod';

const RESULTS = 6;

const page = z.object({ snippets: z.array(z.string()), title: z.string(), url: z.string() });
const shape = z.object({
  grounding: z.object({ generic: z.array(page).default([]) }),
  /** By the address of the page. */
  sources: z
    .record(z.string(), z.object({ age: z.array(z.string().nullable()).nullish() }))
    .default({}),
});

/**
 * Searches with Brave, and with the key of the developer. Brave has no package of its own for this.
 * It gives the parts of the pages that fit, and has no call that reads a page.
 */
export function createBraveSearch(
  home: string,
  address = 'https://api.search.brave.com',
): SearchProvider {
  const url = `${address}/res/v1/llm/context`;
  return createSearchProvider(home, {
    about: 'Finds parts of pages, and cannot read a whole one. The questions go to Brave.',
    authorize: (key) => ({ 'x-subscription-token': key }),
    isSnakeCase: true,
    name: 'brave',
    search: async (ask, { query, since, sites = [] }) => {
      const { grounding, sources } = await ask({
        body: {
          maximumNumberOfUrls: RESULTS,
          // Without this, Brave looks everywhere when these sites have nothing.
          operatorsFallback: false,
          ...writeQuestion(
            [query, sites.map((site) => `site:${site}`).join(' OR ')].join(' ').trim(),
          ),
          ...(since !== undefined && { freshness: `${since}to${today()}` }),
        },
        shape,
        url,
      });
      return grounding.generic.map(({ snippets, title, url: found }) => {
        // The other places say the same day in other words.
        const [, day] = sources[found]?.age ?? [];
        return {
          publishedAt: day ?? undefined,
          text: snippets.join('\n[…]\n'),
          title,
          url: found,
        };
      });
    },
    title: 'Brave',
    // Brave has no call that only looks at the key, so this is the smallest search.
    tryKey: async (ask) => ask({ body: { ...writeQuestion('brave'), count: 1 }, shape, url }),
  });
}

/** Brave gives the question a name of one letter. */
function writeQuestion(question: string): Readonly<Record<string, string>> {
  return Object.fromEntries([['q', question]]);
}

function today(): string {
  const [day = ''] = new Date().toISOString().split('T');
  return day;
}
