import { expect, test } from 'bun:test';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { testPageReader, testSearchProvider } from '@udon/provider-tests';
import type { SearchScript } from '@udon/provider-tests';

import { createSerperSearch } from './index.ts';

const HIDDEN = 'https://www.google.com/goto?url=CAESYwHrOz';

/** From https://serper.dev/playground */
const script: SearchScript = {
  answers: [
    [
      '/',
      ({ get, open }) => {
        const [page] = open([get('url')]);
        return page && { credits: 2, markdown: page.text, metadata: { title: page.title } };
      },
    ],
    [
      '/search',
      ({ find, getWords }) => {
        const sites = getWords('q', 'site:');
        const [since] = getWords('q', 'after:');
        return {
          organic: find({ since, sites }).map(({ day, text, title, url }) => ({
            date: day,
            link: url,
            snippet: text,
            title,
          })),
        };
      },
    ],
  ],
  header: ['x-api-key', ''],
  refusal: { body: { message: 'Unauthorized.', statusCode: 403 }, status: 403 },
};

function create(home: string, address: string): ReturnType<typeof createSerperSearch> {
  return createSerperSearch(home, { read: address, search: address });
}

testSearchProvider(create, script);
testPageReader(create, script);

/** Gives the hidden address for a search, and the real one when somebody asks for it. */
function answerHidden({ url }: Request): Response {
  const link = url.endsWith('/resolve') ? 'https://bun.sh/new' : HIDDEN;
  return Response.json({ organic: [{ link, snippet: '', title: 'New' }] });
}

test('gives the real address of a page that Google hides', async () => {
  using server = Bun.serve({ fetch: answerHidden, port: 0 });
  const provider = create(await mkdtemp(path.join(tmpdir(), 's-')), server.url.origin);
  await provider.account?.connect('a-key');

  const [page] = await provider.search({ query: 'bun' });

  expect(page?.url).toBe('https://bun.sh/new');
});
