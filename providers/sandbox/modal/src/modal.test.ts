import { describe, expect, it } from 'bun:test';

import { testCloudProvider } from '@udon/provider-tests';

import { createModalSandboxes } from './modal.ts';

testCloudProvider('Modal', {
  create: createModalSandboxes,
  findKeyHome: () => Bun.env['UDON_TEST_MODAL'] ?? '',
});

describe('the key of Modal', () => {
  it('needs both parts', async () => {
    const { account } = createModalSandboxes('/no/such/folder');

    await expect(account?.connect('ak-only-one')).rejects.toThrow('two parts');
  });
});
