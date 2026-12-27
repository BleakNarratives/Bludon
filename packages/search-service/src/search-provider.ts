import { chmod, rm } from 'node:fs/promises';
import path from 'node:path';

import type { SearchProvider, SearchRequest, WebPage } from '@udon/provider-api';

import { createAsk } from './ask.ts';
import type { Ask, Caller } from './ask.ts';

/** Only the developer can read it. */
const PRIVATE = 0o600;
const MAX_PAGE_CHARS = 12_000;
/** Everything else cannot be in a header, and the error of `fetch` would show the key. */
const KEY = /^[\u0021-\u007E]+$/u;

/** What is different for each service. */
export interface SearchService extends Pick<SearchProvider, 'about' | 'name' | 'title'> {
  readonly authorize: Caller['authorize'];
  readonly isSnakeCase?: boolean;
  /** The cheapest question that a wrong key cannot ask. */
  readonly tryKey: (ask: Ask) => Promise<unknown>;
  readonly search: (ask: Ask, request: SearchRequest) => Promise<readonly WebPage[]>;
  /** Missing when the service cannot read a page. */
  readonly read?: (ask: Ask, urls: readonly string[]) => Promise<readonly WebPage[]>;
}

/** A search with an account. Its key is a file in the home of Udon. */
export function createSearchProvider(home: string, service: SearchService): SearchProvider {
  const { about, authorize, isSnakeCase = false, name, read, search, title, tryKey } = service;
  const file = path.join(home, `${name}.key`);
  const askWith = (key: string, signal?: AbortSignal): Ask =>
    createAsk({ authorize, isSnakeCase, key, title }, signal);
  const open = async (signal?: AbortSignal): Promise<Ask> => {
    if (!(await Bun.file(file).exists())) {
      throw new Error(
        `Udon has no key for ${title}. The developer saves one with: udon login ${name}`,
      );
    }
    const key = await Bun.file(file).text();
    return askWith(key.trim(), signal);
  };
  return {
    about,
    account: {
      connect: async (key) => {
        const wanted = key.trim();
        if (!KEY.test(wanted)) {
          throw new Error(
            wanted === ''
              ? 'The key is empty.'
              : 'This is no key: it has a space or a strange letter.',
          );
        }
        await tryKey(askWith(wanted));
        await Bun.write(file, wanted, { mode: PRIVATE });
        // The mode counts only for a new file.
        await chmod(file, PRIVATE);
      },
      disconnect: async () => {
        await rm(file, { force: true });
      },
    },
    check: async () => ({ state: (await Bun.file(file).exists()) ? 'ready' : 'unconnected' }),
    name,
    search: async (request, signal) => {
      const pages = await search(await open(signal), request);
      return shorten(pages);
    },
    title,
    ...(read !== undefined && {
      read: async (urls, signal) => {
        const pages = await read(await open(signal), urls);
        return shorten(pages);
      },
    }),
  };
}

function shorten(pages: readonly WebPage[]): readonly WebPage[] {
  return pages.map((page) => ({ ...page, text: page.text.slice(0, MAX_PAGE_CHARS) }));
}
