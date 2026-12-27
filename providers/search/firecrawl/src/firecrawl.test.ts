import { testPageReader, testSearchProvider } from '@udon/provider-tests';
import type { SearchScript } from '@udon/provider-tests';

import { createFirecrawlSearch } from './index.ts';

/** From https://docs.firecrawl.dev/api-reference/endpoint/search */
const script: SearchScript = {
  answers: [
    [
      '/v2/scrape',
      ({ get, open }) => {
        const [page] = open([get('url')]);
        return (
          page && {
            data: { markdown: page.text, metadata: { title: [page.title, 'Bun'] } },
            success: true,
          }
        );
      },
    ],
    [
      '/v2/search',
      ({ find, get }) => ({
        data: {
          web: find({ since: get('date.from'), sites: get('includeDomains') }).map(
            ({ text, title, url }) => ({ description: text, title, url }),
          ),
        },
        success: true,
      }),
    ],
    ['/v2/team/credit-usage', () => ({ data: { remainingCredits: 1000 }, success: true })],
  ],
  header: ['authorization', 'Bearer '],
  refusal: { body: { error: 'Unauthorized: Invalid token', success: false }, status: 401 },
};

testSearchProvider(createFirecrawlSearch, script);
testPageReader(createFirecrawlSearch, script);
