import { describe, expect, it } from 'bun:test';

import { testCloudProvider } from '@udon/provider-tests';

import { createVercelSandboxes } from './vercel.ts';

testCloudProvider('Vercel', {
  create: createVercelSandboxes,
  findKeyHome: () => Bun.env['UDON_TEST_VERCEL'] ?? '',
});

describe('the key of Vercel', () => {
  it('is one token', async () => {
    const { account } = createVercelSandboxes('/no/such/folder');

    await expect(account?.connect('one two')).rejects.toThrow('Give a token of Vercel');
  });
});
