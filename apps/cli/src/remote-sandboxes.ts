import type { SandboxProvider } from '@udon/provider-api';
import { createDaytonaSandboxes } from '@udon/sandbox-daytona';
import { createE2bSandboxes } from '@udon/sandbox-e2b';
import { createModalSandboxes } from '@udon/sandbox-modal';
import { createSailSandboxes } from '@udon/sandbox-sail';
import { createVercelSandboxes } from '@udon/sandbox-vercel';

/** The companies that rent machines. Each one needs a key of the developer. */
export function createRemoteSandboxes(home: string): readonly SandboxProvider[] {
  return [
    createSailSandboxes(home),
    createE2bSandboxes(home),
    createDaytonaSandboxes(home),
    createModalSandboxes(home),
    createVercelSandboxes(home),
  ];
}
