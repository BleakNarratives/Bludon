import { testCloudProvider } from '@udon/provider-tests';

import { createDaytonaSandboxes } from './daytona.ts';

testCloudProvider('Daytona', {
  create: createDaytonaSandboxes,
  findKeyHome: () => Bun.env['UDON_TEST_DAYTONA'] ?? '',
});
