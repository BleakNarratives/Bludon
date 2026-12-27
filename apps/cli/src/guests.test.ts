import { expect, setDefaultTimeout, test } from 'bun:test';
import path from 'node:path';

import { createDesk } from './desk.fixture.ts';
import type { Desk, Finished } from './desk.fixture.ts';
import { openRawDoor } from './guest-door.fixture.ts';

setDefaultTimeout(120_000);

const PUBLIC_KEY = `ssh-ed25519 ${'A'.repeat(68)} anna@laptop`;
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
    'You can watch this session, and not write to it.',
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
