import { findSession, listSessions, readSessionName } from '@udon/session';
import {
  inviteGuest,
  listGuests,
  removeGuest,
  serveDeveloper,
  serveGuest,
} from '@udon/session-host';
import type { Guest } from '@udon/session-host';

import manifest from '../package.json' with { type: 'json' };
import { findHome, nameUdon } from './home.ts';
import { nameHostCommand } from './host.ts';
import { completeWanted, createServerDesk } from './server-desk.ts';

/** The kinds of keys that OpenSSH writes. Nothing else may come into the file of the keys. */
const KEY = /^(?<kind>(?:ssh|ecdsa|sk)-[a-z0-9@.-]+) (?<key>[A-Za-z0-9+/]+=*)(?: .*)?$/u;

/** Serves one connection from another computer. SSH starts it, and knows who is there. */
export async function openDoor(guestId: string | undefined): Promise<void> {
  const home = findHome();
  const { version } = manifest;
  if (guestId !== undefined) {
    await serveGuest(home, guestId, version);
    return;
  }
  await serveDeveloper({
    complete: async (order) => completeWanted(home, order),
    createDesk: async (folder) => createServerDesk(home, folder),
    home,
    nameHost: nameHostCommand,
    version,
  });
}

/** Lets a person see a session of this server. The output is the line for the keys of SSH. */
export async function invite(
  name: string,
  wanted: string | undefined,
  { key: file, write: mayWrite }: { readonly key?: string | undefined; readonly write: boolean },
): Promise<void> {
  const home = findHome();
  const guests = await listGuests(home);
  const isKnown = guests.some((guest) => guest.name === name);
  if (file === undefined && !isKnown) {
    throw new Error(`Name the file with the public key of ${name}: --key ${name}.pub`);
  }
  const key = file === undefined ? undefined : await readKey(file);
  const session = await findSession(home, process.cwd(), wanted ?? 'latest');
  const { guest } = await inviteGuest(home, { mayWrite, name, sessionId: session.id });
  const title = await nameSession(home, session);
  tell(
    `${name} can ${mayWrite ? 'watch and write to' : 'watch'} this session: ${title}\nThey see all that the agent sees, also the output of commands.`,
  );
  if (mayWrite) {
    tell(
      `After a message of ${name}, each step outside of a sandbox waits for your yes. In a sandbox, the agent does what ${name} asks.`,
    );
  }
  if (key !== undefined) {
    tell('This line belongs into ~/.ssh/authorized_keys of this server:');
    process.stdout.write(`${writeKeyLine(guest, key)}\n`);
  }
  tell(`${name} then runs: udon join <you>@<this server>\nudon uninvite ${name} ends it.`);
}

export async function showGuests(): Promise<void> {
  const home = findHome();
  const guests = await listGuests(home);
  const lines = await Promise.all(
    guests.map(async ({ name, sessions }) => {
      const titles = await Promise.all(
        sessions.map(async ({ id, mayWrite }) => {
          const right = mayWrite ? 'watches and writes' : 'watches';
          return `  ${id}  ${right}  ${await readSessionName(home, id)}`.trimEnd();
        }),
      );
      return [name, ...titles].join('\n');
    }),
  );
  process.stdout.write(lines.length === 0 ? 'Nobody is invited.\n' : `${lines.join('\n')}\n`);
}

/** Their open screens close within some seconds. */
export async function uninvite(name: string): Promise<void> {
  if (!(await removeGuest(findHome(), name))) {
    throw new Error(`There is no guest ${name}. udon guests shows all of them.`);
  }
  tell(
    `${name} has no access any more. The line of the key in ~/.ssh/authorized_keys opens nothing now, so you can delete it.`,
  );
}

async function nameSession(
  home: string,
  { id, repo }: Awaited<ReturnType<typeof findSession>>,
): Promise<string> {
  const sessions = await listSessions(home, repo);
  const title = sessions.find((session) => session.id === id)?.title ?? '';
  return title === '' ? id : title;
}

/** A private key must never come here, and a line more would be another key. */
async function readKey(file: string): Promise<string> {
  const text = await Bun.file(file).text();
  const found = KEY.exec(text.trim())?.groups;
  if (found === undefined) {
    throw new Error(`${file} is no public key of SSH. Its name usually ends with .pub.`);
  }
  return `${found['kind']} ${found['key']}`;
}

/**
 * With this line, the key opens only this one program: no shell, no files, no ports. The guest is
 * in the line, so a guest cannot say that they are somebody else.
 */
function writeKeyLine({ id, name }: Guest, key: string): string {
  const own = Bun.env['UDON_HOME'];
  const command = [
    ...(own === undefined ? [] : ['env', `UDON_HOME=${findHome()}`]),
    ...nameUdon(),
    'door',
    id,
  ];
  const words = command.map((word) => quote(word)).join(' ');
  return `restrict,command="${words}" ${key} udon-${name}`;
}

/** The line has quotes of its own around the command, and any shell can read it. */
function quote(word: string): string {
  if (/["'\\\n]/u.test(word)) {
    throw new Error(`SSH cannot start Udon from a folder with a quote in its name: ${word}`);
  }
  return /^[\w./=-]+$/u.test(word) ? word : `'${word}'`;
}

/** The output is only for the line, so that it can go into a file. */
function tell(text: string): void {
  process.stderr.write(`${text}\n`);
}
