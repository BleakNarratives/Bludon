import { expect, test } from 'bun:test';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { z } from 'zod';

import { createSearchProvider } from './index.ts';

const KEY = 'a-secret-key';

test.each([
  { answer: { error: `The key ${KEY} is old.` }, expected: 'said 401: The key [your key] is old.' },
  { answer: '<h1>Away</h1>', expected: 'said 401: no reason' },
])('says why a service refuses, and never the key: $expected', async ({ answer, expected }) => {
  using server = Bun.serve({ fetch: () => Response.json(answer, { status: 401 }), port: 0 });
  const provider = createSearchProvider(await mkdtemp(path.join(tmpdir(), 's-')), {
    about: 'Searches.',
    authorize: (key) => ({ 'x-api-key': key }),
    name: 'mine',
    search: async (ask) => ask({ shape: z.array(z.never()), url: server.url.href }),
    title: 'Mine',
    tryKey: async (ask) => ask({ shape: z.unknown(), url: server.url.href }),
  });

  await expect(provider.account?.connect(KEY)).rejects.toThrow(expected);
});
