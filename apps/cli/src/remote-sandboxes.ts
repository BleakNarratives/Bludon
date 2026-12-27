import type { SandboxProvider } from '@udon/provider-api';
import { createDaytonaSandboxes } from '@udon/sandbox-daytona';
import { createE2bSandboxes } from '@udon/sandbox-e2b';
import { createSailSandboxes } from '@udon/sandbox-sail';

/** The companies that rent machines. Each one needs a key of the developer. */
export function createRemoteSandboxes(home: string): readonly SandboxProvider[] {
  return [createSailSandboxes(home), createE2bSandboxes(home), createDaytonaSandboxes(home)];
}
