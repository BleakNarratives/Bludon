import { testPageReader, testSearchProvider } from '@udon/provider-tests';
import type { SearchScript } from '@udon/provider-tests';

import { createExaSearch } from './index.ts';

/** From https://docs.exa.ai/reference/search */
const script: SearchScript = {
  answers: [
    [
      '/contents',
      ({ get, open }) => ({
        results: open(get('urls')).map(({ day, text, title, url }) => ({
          publishedDate: day,
          text,
          title,
          url,
        })),
      }),
    ],
    [
      '/search',
      ({ find, get }) => ({
        results: find({ since: get('startPublishedDate'), sites: get('includeDomains') }).map(
          ({ day, text, title, url }) => ({ highlights: [text], publishedDate: day, title, url }),
        ),
      }),
    ],
  ],
  header: ['x-api-key', ''],
  refusal: { body: { error: 'Invalid API key' }, status: 401 },
};

testSearchProvider(createExaSearch, script);
testPageReader(createExaSearch, script);
