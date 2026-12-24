import { chmod, rm } from 'node:fs/promises';
import path from 'node:path';

import type { Client, Sailbox, SailboxCheckpoint } from '@sailresearch/sdk';

/** All sandboxes of Udon are in this app, so Udon never touches another machine of the account. */
const APP = 'udon';
/** Only the developer can read it. */
const PRIVATE = 0o600;

/** What a call to Sail needs. */
export interface Account {
  /** The id of the app that owns the sandboxes of Udon. */
  readonly appId: string;
  readonly client: Client;
  readonly boxes: typeof Sailbox;
  readonly checkpoints: typeof SailboxCheckpoint;
  /** Sail does not know the machine or the checkpoint. */
  readonly isGone: (error: unknown) => boolean;
  readonly isMissingFile: (error: unknown) => boolean;
}

/** Gives the account, and asks Sail for it only once. */
export function createAccount(home: string): () => Promise<Account> {
  let account: Promise<Account> | undefined;
  return async () => {
    account ??= openAccount(home);
    try {
      return await account;
    } catch (error) {
      // The developer can save a key, and then the next try works.
      account = undefined;
      throw error;
    }
  };
}

async function openAccount(home: string): Promise<Account> {
  if (!(await hasKey(home))) {
    throw new Error('Udon has no key for Sail. Save one: udon login sail');
  }
  const key = await Bun.file(findKey(home)).text();
  return connect(key.trim());
}

async function connect(apiKey: string): Promise<Account> {
  // It loads a native library, and most sessions never need it.
  const sdk = await import('@sailresearch/sdk');
  const client = sdk.Client.fromConfig({ apiKey });
  const { id } = await client.findApp(APP, true);
  return {
    appId: id,
    boxes: sdk.Sailbox,
    checkpoints: sdk.SailboxCheckpoint,
    client,
    isGone: (error) => error instanceof sdk.NotFoundError,
    isMissingFile: (error) => error instanceof sdk.FileNotFoundError,
  };
}

export async function hasKey(home: string): Promise<boolean> {
  return Bun.file(findKey(home)).exists();
}

/** Saves the key when Sail accepts it. */
export async function saveKey(home: string, key: string): Promise<void> {
  const wanted = key.trim();
  if (wanted === '') {
    throw new Error('The key is empty.');
  }
  await connect(wanted);
  const file = findKey(home);
  await Bun.write(file, wanted, { mode: PRIVATE });
  // The mode counts only for a new file.
  await chmod(file, PRIVATE);
}

export async function deleteKey(home: string): Promise<void> {
  await rm(findKey(home), { force: true });
}

function findKey(home: string): string {
  return path.join(home, 'sail.key');
}
