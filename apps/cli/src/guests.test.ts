import { expect, setDefaultTimeout, test } from 'bun:test';
import path from 'node:path';

import { createDesk } from './desk.fixture.ts';
import type { Desk, Finished } from './desk.fixture.ts';
import { NEWS_LINK, openRawDoor } from './guest-door.fixture.ts';

setDefaultTimeout(120_000);

const PUBLIC_KEY = `ssh-ed25519 ${'A'.repeat(68)} anna@laptop`;
const CANNOT_WRITE = 'You can watch this session, and not write to it.';
const LINE = /^restrict,command="[^"\n]* door (?<id>[\da-f-]{36})" ssh-ed25519 A+ udon-anna$/mu;

function readId(events: Finished['events']): string {
  return events.find((event) => event.type === 'session_opened')?.sessionId ?? '';
}

/** Writes a session, and invites anna to it. */
async function invite(desk: Desk, ...options: readonly string[]): Promise<string> {
  await desk.file('anna.pub').write(PUBLIC_KEY);
  const { shown } = await desk.tell(
    ['invite', 'anna', '--key', path.join(desk.repo, 'anna.pub'), ...options],
    '',
  );
  return LINE.exec(shown)?.groups?.['id'] ?? shown;
}

test('an invitation opens one session, and none of the calls of the developer', async () => {
  const desk = await createDesk();
  const { events } = await desk.run(['run', 'the other work'], [{ text: 'Done.' }]);
  await desk.run(['run', 'paint the wall'], [{ text: 'It is blue.' }]);
  await using door = await openRawDoor(desk, await invite(desk));
  const other = readId(events);

  const sessions = await door.call('listSessions');

  expect(door.hello).toBe('udon-door 1');
  expect(sessions).toContain('paint the wall');
  expect(sessions).not.toContain('the other work');
  await expect(door.call('say', other, 'hello', crypto.randomUUID())).resolves.toContain(
    'You are not invited to this session.',
  );
});

test('a guest cannot use the calls of the developer', async () => {
  const desk = await createDesk();
  await desk.run(['run', 'paint the wall'], [{ text: 'It is blue.' }]);
  await using door = await openRawDoor(desk, await invite(desk));

  await expect(door.call('desk', desk.repo)).resolves.toContain('"reject"');
  await expect(door.call('open', {})).resolves.toContain('"reject"');
});

test('a guest who can only watch cannot write', async () => {
  const desk = await createDesk();
  const { events } = await desk.run(['run', 'paint the wall'], [{ text: 'It is blue.' }]);
  const id = readId(events);
  await using door = await openRawDoor(desk, await invite(desk));

  await expect(door.call('say', id, 'paint it red', crypto.randomUUID())).resolves.toContain(
    CANNOT_WRITE,
  );
});

test('the right to write counts only for the session that it was given for', async () => {
  const desk = await createDesk();
  const first = await desk.run(['run', 'paint the wall'], [{ text: 'It is blue.' }]);
  const second = await desk.run(['run', 'paint the door'], [{ text: 'It is red.' }]);
  const [wall, door] = [readId(first.events), readId(second.events)];
  const id = await invite(desk, wall);
  await invite(desk, door, '--write');
  await using guest = await openRawDoor(desk, id);

  const { shown } = await desk.tell(['guests'], '');

  expect(shown).toMatch(new RegExp(`${wall} +watches(?! and)`, 'u'));
  expect(shown).toMatch(new RegExp(`${door} +watches and writes`, 'u'));
  await expect(guest.call('say', wall, 'paint it red', crypto.randomUUID())).resolves.toContain(
    CANNOT_WRITE,
  );
  await expect(guest.call('say', door, 'paint it blue', crypto.randomUUID())).resolves.toContain(
    'Nobody has this session open now',
  );

  // An invitation to one session takes nothing away in another one.
  await invite(desk, wall);
  await expect(guest.call('say', door, 'paint it blue', crypto.randomUUID())).resolves.toContain(
    'Nobody has this session open now',
  );
});

test('a guest cannot write to the session that they watch with the right for another one', async () => {
  const desk = await createDesk();
  const other = await desk.run(['run', 'paint the door'], [{ text: 'It is red.' }]);
  const { events } = await desk.run(['run', 'paint the wall'], [{ text: 'It is blue.' }]);
  const [door, wall] = [readId(other.events), readId(events)];
  const id = await invite(desk, wall);
  await invite(desk, door, '--write');
  await using screen = await desk.open([{ text: 'Never.' }], ['--resume', wall]);
  await screen.waitFor('It is blue.');
  await using guest = await openRawDoor(desk, id);
  await guest.call('watch', wall, NEWS_LINK);
  await screen.waitFor('◉ anna');

  await expect(guest.call('say', door, 'paint it red', crypto.randomUUID())).resolves.toContain(
    '"reject"',
  );
  await expect(guest.call('say', wall, 'paint it red', crypto.randomUUID())).resolves.toContain(
    CANNOT_WRITE,
  );
  await expect(screen.waitFor('◉ anna here')).resolves.not.toContain('paint it red');
});

test('the screen of the developer never shows an old right of a guest', async () => {
  const desk = await createDesk();
  const { events } = await desk.run(['run', 'paint the wall'], [{ text: 'It is blue.' }]);
  const wall = readId(events);
  const id = await invite(desk, wall);
  await using screen = await desk.open([], ['--resume', wall]);
  await screen.waitFor('It is blue.');
  await using guest = await openRawDoor(desk, id);
  await guest.call('watch', wall, NEWS_LINK);
  await screen.waitFor('anna here');

  await invite(desk, wall, '--write');
  await screen.waitUntilGone('anna here');
  await guest.call('watch', wall, NEWS_LINK);

  await expect(screen.waitFor('anna writes here')).resolves.toContain('It is blue.');
});

test('an old list of guests gives no right that nobody can place', async () => {
  const desk = await createDesk();
  const first = await desk.run(['run', 'paint the wall'], [{ text: 'It is blue.' }]);
  const second = await desk.run(['run', 'paint the door'], [{ text: 'It is red.' }]);
  const sessions = [readId(first.events), readId(second.events)];
  const [anna, ben] = [crypto.randomUUID(), crypto.randomUUID()];
  await Bun.write(
    path.join(desk.home, 'state', 'guests.json'),
    JSON.stringify({
      guests: [
        { id: anna, mayWrite: true, name: 'anna', sessions },
        { id: ben, mayWrite: true, name: 'ben', sessions: sessions.slice(1) },
      ],
    }),
  );
  await using both = await openRawDoor(desk, anna);
  await using one = await openRawDoor(desk, ben);

  for (const session of sessions) {
    await expect(both.call('say', session, 'hello', crypto.randomUUID())).resolves.toContain(
      CANNOT_WRITE,
    );
  }
  await expect(one.call('say', sessions[1], 'hello', crypto.randomUUID())).resolves.toContain(
    'Nobody has this session open now',
  );
});

test('udon uninvite closes what is open, and the old key opens nothing after a new invitation', async () => {
  const desk = await createDesk();
  await desk.run(['run', 'paint the wall'], [{ text: 'It is blue.' }]);
  const old = await invite(desk);
  await using door = await openRawDoor(desk, old);
  await door.call('enter');

  await desk.tell(['uninvite', 'anna'], '');
  await door.ended;
  const next = await invite(desk);
  await using late = await openRawDoor(desk, old);

  expect(next).not.toBe(old);
  await expect(late.call('enter')).resolves.toContain('This invitation does not count any more.');
});

test('a private key is no key for an invitation', async () => {
  const desk = await createDesk();
  await desk.run(['run', 'paint the wall'], [{ text: 'It is blue.' }]);
  await desk.file('anna').write('-----BEGIN OPENSSH PRIVATE KEY-----\nsecret words\n');

  const { exitCode, shown } = await desk.tell(
    ['invite', 'anna', '--key', path.join(desk.repo, 'anna')],
    '',
  );

  expect(exitCode).toBe(1);
  expect(shown).toContain('is no public key of SSH');
  expect(shown).not.toContain('secret words');
});
