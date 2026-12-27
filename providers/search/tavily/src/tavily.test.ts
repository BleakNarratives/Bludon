import { testPageReader, testSearchProvider } from '@udon/provider-tests';
import type { SearchScript } from '@udon/provider-tests';

import { createTavilySearch } from './index.ts';

/** From https://docs.tavily.com/documentation/api-reference/endpoint/search */
const script: SearchScript = {
  answers: [
    [
      '/extract',
      ({ get, open }) => ({
        results: open(get('urls')).map(({ text, url }) =>
          Object.fromEntries([
            ['url', url],
            ['raw_content', text],
            ['published_date', null],
          ]),
        ),
      }),
    ],
    [
      '/search',
      ({ find, get }) => ({
        results: find({ since: get('start_date'), sites: get('include_domains') }).map(
          ({ day, text, title, url }) =>
            Object.fromEntries([
              ['title', title],
              ['url', url],
              ['content', text],
              ['published_date', day],
            ]),
        ),
      }),
    ],
    ['/usage', () => ({ key: { limit: 1000, usage: 150 } })],
  ],
  header: ['authorization', 'Bearer '],
  refusal: {
    body: { detail: { error: 'Unauthorized: missing or invalid API key.' } },
    status: 401,
  },
};

testSearchProvider(createTavilySearch, script);
testPageReader(createTavilySearch, script);
