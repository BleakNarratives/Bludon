import { afterAll, beforeAll, describe, expect, it, setDefaultTimeout } from 'bun:test';
import { mkdir, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { BrowserProvider } from '@udon/provider-api';
import { testBrowserProvider } from '@udon/provider-tests';
import { chromium } from 'playwright-core';

import { createBrowsers } from './index.ts';

setDefaultTimeout(120_000);

const HOME = path.join(tmpdir(), `udon-browsers-${Bun.randomUUIDv7()}`);
const HOSTED = ['browserbase', 'browser-use', 'steel'];

function choose(name: string): BrowserProvider {
  const found = createBrowsers(HOME).find((one) => one.name === name);
  if (found === undefined) {
    throw new Error(`There is no ${name}`);
  }
  return found;
}

/** As after an installation, without a download for each run of the tests. */
beforeAll(async () => {
  const packages = path.join(HOME, 'tools', 'node_modules');
  await mkdir(packages, { recursive: true });
  const own = path.dirname(Bun.fileURLToPath(import.meta.resolve('playwright-core')));
  await symlink(own, path.join(packages, 'playwright-core'));
});

afterAll(async () => {
  await rm(HOME, { force: true, recursive: true });
});

describe.skipIf(Bun.which('agent-browser') === null)('agent-browser', () => {
  testBrowserProvider(choose('agent-browser'));
});

describe.skipIf(Bun.which(chromium.executablePath()) === null)('Playwright', () => {
  testBrowserProvider(choose('playwright'));
});

describe('a hosted browser', () => {
  it.each(HOSTED)('says how to give a key for %s before it opens a page', async (name) => {
    const steps = [{ do: 'open', url: 'https://example.com' }] as const;

    await expect(choose(name).run('t-hosted', steps)).rejects.toThrow(/udon (?:init|login)/u);
  });

  it.each(HOSTED)('takes no empty key for %s', async (name) => {
    await expect(choose(name).account?.connect(' ')).rejects.toThrow('The key is empty.');
  });
});
