import type { App, ModalClient, NotFoundError, SandboxFilesystemNotFoundError } from 'modal';

/** What a call to Modal needs. */
export interface Account {
  /** All machines of Udon are in one app of the developer. */
  readonly app: App;
  readonly client: ModalClient;
  readonly errors: {
    readonly gone: typeof NotFoundError;
    readonly noFile: typeof SandboxFilesystemNotFoundError;
  };
}

/** Rejects when Modal does not accept the key. */
export async function openAccount(key: string): Promise<Account> {
  const parts = readKey(key);
  // It takes a moment to load, and most sessions never need it.
  const sdk = await import('modal');
  const client = new sdk.ModalClient(parts);
  return {
    app: await client.apps.fromName('udon', { createIfMissing: true }),
    client,
    errors: { gone: sdk.NotFoundError, noFile: sdk.SandboxFilesystemNotFoundError },
  };
}

/** Modal shows its key as a command with both parts, so the whole command is good too. */
function readKey(key: string): { readonly tokenId: string; readonly tokenSecret: string } {
  const [tokenId] = /\bak-\w+/u.exec(key) ?? [];
  const [tokenSecret] = /\bas-\w+/u.exec(key) ?? [];
  if (tokenId === undefined || tokenSecret === undefined) {
    throw new Error('A key of Modal has two parts. Give both in one line: ak-... as-...');
  }
  return { tokenId, tokenSecret };
}
