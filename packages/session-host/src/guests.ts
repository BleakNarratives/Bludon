import { chmod, mkdir, rename } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

/** Only the developer reads and changes the list. */
const PRIVATE_FILE = 0o600;
const PRIVATE_FOLDER = 0o700;
/** It stands in the messages and in a command of the shell. */
const NAME = /^[a-z][a-z0-9-]{0,29}$/u;
/** The chat shows these for others. */
const TAKEN = new Set(['agent', 'developer', 'system', 'udon', 'you']);

const invited = z.strictObject({ id: z.string(), mayWrite: z.boolean() });

const guest = z.strictObject({
  /** Stands in the line of the SSH key. A new invitation has a new one, so an old line opens nothing. */
  id: z.string(),
  name: z.string().regex(NAME),
  /** The only sessions that the guest can see, each with its own right. */
  sessions: z.array(invited),
});

/** Before 2026-12-28, a guest had one right for all sessions. */
const oldGuest = guest
  .extend({ mayWrite: z.boolean(), sessions: z.array(z.string()) })
  .transform(({ id, mayWrite, name, sessions }) => ({
    id,
    name,
    // With more than one, nobody knows which session the developer meant.
    sessions: sessions.map((one) => ({ id: one, mayWrite: mayWrite && sessions.length === 1 })),
  }));

export type Guest = Readonly<z.infer<typeof guest>>;

const file = z.strictObject({ guests: z.array(z.union([guest, oldGuest])) });

export interface Invitation {
  readonly name: string;
  readonly mayWrite: boolean;
  readonly sessionId: string;
}

/** Each person that the developer invited to a session. A file with a mistake lets nobody in. */
export async function listGuests(home: string): Promise<readonly Guest[]> {
  const list = Bun.file(findList(home));
  return (await list.exists()) ? file.parse(await list.json()).guests : [];
}

export async function findGuest(home: string, id: string): Promise<Guest | undefined> {
  const guests = await listGuests(home);
  return guests.find((one) => one.id === id);
}

/** Lets a person see one session, and changes no right in the others. Gives the person, and if they are new. */
export async function inviteGuest(
  home: string,
  { mayWrite, name, sessionId }: Invitation,
): Promise<{ readonly guest: Guest; readonly isNew: boolean }> {
  if (!NAME.test(name) || TAKEN.has(name)) {
    throw new Error(
      `"${name}" cannot be the name of a guest. Use small letters, numbers and "-", for example anna.`,
    );
  }
  const guests = await listGuests(home);
  const known = guests.find((one) => one.name === name);
  const next = {
    id: known?.id ?? crypto.randomUUID(),
    name,
    sessions: [
      ...(known?.sessions ?? []).filter((one) => one.id !== sessionId),
      { id: sessionId, mayWrite },
    ],
  };
  await write(home, [...guests.filter((one) => one !== known), next]);
  return { guest: next, isNew: known === undefined };
}

/** Takes all rights of a guest back. Gives false when there is no such guest. */
export async function removeGuest(home: string, name: string): Promise<boolean> {
  const guests = await listGuests(home);
  const rest = guests.filter((one) => one.name !== name);
  await write(home, rest);
  return rest.length < guests.length;
}

async function write(home: string, guests: readonly Guest[]): Promise<void> {
  const place = findList(home);
  await mkdir(path.dirname(place), { mode: PRIVATE_FOLDER, recursive: true });
  const next = `${place}.${crypto.randomUUID()}`;
  await Bun.write(next, `${JSON.stringify({ guests }, undefined, '  ')}\n`);
  await chmod(next, PRIVATE_FILE);
  // Nobody reads a half list.
  await rename(next, place);
}

function findList(home: string): string {
  return path.join(home, 'state', 'guests.json');
}
