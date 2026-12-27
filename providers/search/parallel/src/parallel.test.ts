import { testPageReader, testSearchProvider } from '@udon/provider-tests';
import type { SearchScript } from '@udon/provider-tests';

import { createParallelSearch } from './index.ts';

const POLICY = 'advanced_settings.source_policy';

/** From https://docs.parallel.ai/api-reference/search/web */
const script: SearchScript = {
  answers: [
    [
      '/v1/extract',
      ({ get, open }) => ({
        errors: [],
        results: open(get('urls')).map(({ text, title, url }) =>
          Object.fromEntries<unknown>([
            ['url', url],
            ['title', title],
            ['excerpts', []],
            ['full_content', get('advanced_settings.full_content') === undefined ? null : text],
          ]),
        ),
      }),
    ],
    [
      '/v1/search',
      ({ find, get }) =>
        get('search_queries') === undefined
          ? undefined
          : {
              results: find({
                since: get(`${POLICY}.after_date`),
                sites: get(`${POLICY}.include_domains`),
              }).map(({ day, text, title, url }) =>
                Object.fromEntries<unknown>([
                  ['url', url],
                  ['title', title],
                  ['publish_date', day],
                  ['excerpts', [text]],
                ]),
              ),
            },
    ],
  ],
  header: ['x-api-key', ''],
  refusal: { body: { code: 16, message: 'Invalid API key (C.1)' }, status: 401 },
};

testSearchProvider(createParallelSearch, script);
testPageReader(createParallelSearch, script);
