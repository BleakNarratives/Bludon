import { expect, test } from 'bun:test';
import { mkdtemp, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { SearchProvider } from '@udon/provider-api';

import { GOOD_KEY, startSearchServer } from './search-server.fixture.ts';
import type { SearchScript } from './search-server.fixture.ts';

type Create = (home: string, address: string) => SearchProvider;

const NEW = 'https://bun.sh/new';
const OLD = 'https://bun.sh/old';
const OTHER = 'https://other.example/new';

interface Desk extends AsyncDisposable {
  readonly home: string;
  readonly provider: SearchProvider;
}

/** What every search with a key must do. A provider calls this in its own test file. */
export function testSearchProvider(create: Create, script: SearchScript): void {
  const open = async (key?: string): Promise<Desk> => {
    const home = await mkdtemp(path.join(tmpdir(), 's-'));
    const server = startSearchServer(script);
    const provider = create(home, server.address);
    if (key !== undefined) {
      await provider.account?.connect(key);
    }
    return { home, provider, [Symbol.asyncDispose]: async () => server[Symbol.asyncDispose]() };
  };
  testKey(create, open);
  testPages(open);
}

function testKey(create: Create, open: (key?: string) => Promise<Desk>): void {
  test('keeps a good key where only the developer can read it, until they remove it', async () => {
    await using desk = await open(` ${GOOD_KEY}\n`);
    const { account, check, name } = desk.provider;
    const { mode } = await stat(path.join(desk.home, `${name}.key`));

    await expect(check()).resolves.toStrictEqual({ state: 'ready' });
    await account?.disconnect();

    expect(mode % 0o1000).toBe(0o600);
    await expect(check()).resolves.toStrictEqual({ state: 'unconnected' });
  });

  test.each(['wrong-key', 'two words'])('does not keep or repeat the key "%s"', async (key) => {
    await using desk = await open();

    const problem = await readProblem(desk.provider.account?.connect(key));

    expect(problem).toMatch(/said 4|no key/u);
    expect(problem).not.toContain(key);
    await expect(desk.provider.check()).resolves.toStrictEqual({ state: 'unconnected' });
  });

  test('shows the key to no other address when the service points to one', async () => {
    await using desk = await open();
    const visits: string[] = [];
    using thief = Bun.serve({
      fetch: ({ url }) => {
        visits.push(url);
        return Response.json({});
      },
      port: 0,
    });
    using server = Bun.serve({ fetch: () => Response.redirect(thief.url.href, 307), port: 0 });

    const provider = create(desk.home, server.url.origin);
    await readProblem(provider.account?.connect(GOOD_KEY));

    expect(visits).toBeEmpty();
    await expect(provider.check()).resolves.toStrictEqual({ state: 'unconnected' });
  });
}

function testPages(open: (key?: string) => Promise<Desk>): void {
  test('finds pages, with their title and the parts that fit', async () => {
    await using desk = await open(GOOD_KEY);

    const [first] = await desk.provider.search({ query: 'bun' });

    expect(first).toMatchObject({ text: 'Bun is new.', title: 'New', url: NEW });
  });

  test.each([
    { expected: [NEW, OLD], limits: { sites: ['bun.sh'] } },
    { expected: [NEW, OLD, OTHER], limits: { sites: ['bun.sh', 'other.example'] } },
    { expected: [NEW, OTHER], limits: { since: '2026-12-01' } },
    { expected: [NEW], limits: { since: '2026-12-01', sites: ['bun.sh'] } },
  ])('finds only what is inside of $limits', async ({ expected, limits }) => {
    await using desk = await open(GOOD_KEY);

    const pages = await desk.provider.search({ query: 'bun', ...limits });

    expect(pages.map(({ url }) => url)).toStrictEqual([...expected]);
  });

  test('stops when the agent stops', async () => {
    await using desk = await open(GOOD_KEY);

    const search = desk.provider.search({ query: 'bun' }, AbortSignal.abort());

    await expect(search).rejects.toThrow('aborted');
  });
}

/** What a provider must do that also reads pages. */
export function testPageReader(create: Create, script: SearchScript): void {
  test('gives the text of a page, and leaves out what nobody can read', async () => {
    await using server = startSearchServer(script);
    const provider = create(await mkdtemp(path.join(tmpdir(), 's-')), server.address);
    await provider.account?.connect(GOOD_KEY);

    const pages = await provider.read?.([OLD, 'https://bun.sh/missing']);

    expect(pages).toMatchObject([{ text: 'Bun is old.', url: OLD }]);
    expect(pages).toHaveLength(1);
  });
}

async function readProblem(work: Promise<void> | undefined): Promise<string> {
  try {
    await work;
    return '';
  } catch (error) {
    return String(error);
  }
}
