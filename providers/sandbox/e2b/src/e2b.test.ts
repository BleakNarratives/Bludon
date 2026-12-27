import { testCloudProvider } from '@udon/provider-tests';

import { createE2bSandboxes } from './e2b.ts';

testCloudProvider('E2B', {
  create: createE2bSandboxes,
  findKeyHome: () => Bun.env['UDON_TEST_E2B'] ?? '',
});
