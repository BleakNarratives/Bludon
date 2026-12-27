import { testPageReader, testSearchProvider } from '@udon/provider-tests';
import type { SearchScript } from '@udon/provider-tests';
import { z } from 'zod';

import { createPerplexitySearch } from './index.ts';

/** From `12/27/2026` to `2026-12-27`. */
function readDay(written: unknown): string {
  const [month, day, year] = z.string().default('').parse(written).split('/');
  return [year, month, day].filter((part) => part !== undefined).join('-');
}

/** From https://docs.perplexity.ai/api-reference/search-post and context-post */
const script: SearchScript = {
  answers: [
    [
      '/search',
      ({ find, get }) => ({
        id: 'a-search',
        results: find({
          since: readDay(get('search_after_date_filter')),
          sites: get('search_domain_filter'),
        }).map(({ day, text, title, url }) => ({ date: day, snippet: text, title, url })),
      }),
    ],
    [
      '/v1/context',
      ({ get, open }) => ({
        results: [
          ...open(get('urls')).map(({ text, title, url }) => ({
            markdown: text,
            metadata: { title },
            status: { type: 'ok' },
            url,
          })),
          { status: { type: 'crawl_failed' }, url: 'https://bun.sh/missing' },
        ],
      }),
    ],
  ],
  header: ['authorization', 'Bearer '],
  refusal: {
    body: { error: { code: 401, message: 'Invalid API key provided.', type: 'invalid_api_key' } },
    status: 401,
  },
};

testSearchProvider(createPerplexitySearch, script);
testPageReader(createPerplexitySearch, script);
