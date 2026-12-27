import type { DaytonaV2Client } from '@daytona/sdk';
import type {
  ConnectionError,
  FileNotFoundError,
  NotFoundError,
  SandboxWakingError,
} from '@daytona/sdk/v2';

/** What a call to Daytona needs. */
export interface Account {
  readonly client: DaytonaV2Client;
  readonly errors: {
    /** The connection broke. */
    readonly cut: typeof ConnectionError;
    readonly gone: typeof NotFoundError;
    readonly noFile: typeof FileNotFoundError;
    readonly waking: typeof SandboxWakingError;
  };
}

/** Rejects when Daytona does not accept the key. */
export async function openAccount(apiKey: string): Promise<Account> {
  // It takes a moment to load, and most sessions never need it.
  const [sdk, errors] = await Promise.all([import('@daytona/sdk'), import('@daytona/sdk/v2')]);
  // Without the second option, a connection that waits for news keeps Udon open for ten seconds.
  const client = new sdk.Daytona({ apiKey, events: { idleCloseSeconds: 1 } }).v2;
  await client.currentApiKey();
  return {
    client,
    errors: {
      cut: errors.ConnectionError,
      gone: errors.NotFoundError,
      noFile: errors.FileNotFoundError,
      waking: errors.SandboxWakingError,
    },
  };
}
