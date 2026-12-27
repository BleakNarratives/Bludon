import { expect, test } from 'bun:test';

import { testSearchProvider } from '@udon/provider-tests';
import type { SearchScript } from '@udon/provider-tests';
import { z } from 'zod';

import { createBraveSearch } from './index.ts';

/** From https://api-dashboard.search.brave.com/documentation/services/llm-context */
const script: SearchScript = {
  answers: [
    [
      '/res/v1/llm/context',
      ({ find, get, getWords }) => {
        const sites = getWords('q', 'site:');
        const [since] = z.string().default('').parse(get('freshness')).split('to');
        const pages = find({ since, sites });
        return {
          grounding: {
            generic: pages.map(({ text, title, url }) => ({ snippets: [text], title, url })),
            map: [],
          },
          sources: Object.fromEntries(
            pages.map(({ day, url }) => [
              url,
              { age: ['A day', day, '7 days ago', `${day}T00:00Z`] },
            ]),
          ),
        };
      },
    ],
  ],
  header: ['x-subscription-token', ''],
  refusal: {
    body: {
      error: { detail: 'The provided subscription token is invalid.', status: 422 },
      type: 'ErrorResponse',
    },
    status: 422,
  },
};

testSearchProvider(createBraveSearch, script);

test('says that it cannot read a page', () => {
  expect(createBraveSearch('/nowhere').read).toBeUndefined();
});
