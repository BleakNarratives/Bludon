import { lstat } from 'node:fs/promises';
import path from 'node:path';
import { parseEnv } from 'node:util';

const ENV_FILE = '.env';
const SERVICE = 'udon';

export interface SecretValue {
  readonly value: string;
  /** Where it was, for a person. */
  readonly place: string;
}

/** Looks for the values in the `.env` of the project, and then in the keychain of the system. */
export async function findValues(
  project: string,
  names: readonly string[],
): Promise<ReadonlyMap<string, SecretValue>> {
  const file = await readEnvFile(project);
  const values = new Map<string, SecretValue>();
  for (const name of names) {
    const own = file.get(name) ?? '';
    const value = own === '' ? await readKeychain(project, name) : own;
    if (value !== '') {
      values.set(name, { place: own === '' ? 'your keychain' : ENV_FILE, value });
    }
  }
  return values;
}

/** Gives false when this computer has no keychain that works. */
export async function keepValue(project: string, name: string, value: string): Promise<boolean> {
  try {
    await Bun.secrets.set({ name: nameEntry(project, name), service: SERVICE, value });
    return true;
  } catch {
    return false;
  }
}

async function readEnvFile(project: string): Promise<ReadonlyMap<string, string | undefined>> {
  const file = path.join(project, ENV_FILE);
  const found = await lstat(file).catch(() => null);
  // An agent could make a link to another file of the developer.
  return found?.isFile() === true
    ? new Map(Object.entries(parseEnv(await Bun.file(file).text())))
    : new Map();
}

async function readKeychain(project: string, name: string): Promise<string> {
  try {
    return (await Bun.secrets.get({ name: nameEntry(project, name), service: SERVICE })) ?? '';
  } catch {
    // Udon asks for the value then.
    return '';
  }
}

function nameEntry(project: string, name: string): string {
  return `${name} ${project}`;
}
