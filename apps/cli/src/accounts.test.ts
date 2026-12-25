import { expect, setDefaultTimeout, test } from 'bun:test';
import path from 'node:path';

import { createDesk } from './desk.fixture.ts';
import type { Desk, Finished } from './desk.fixture.ts';
import { startModelServer } from './model-server.fixture.ts';

// Each test starts the real command, also on a busy computer.
setDefaultTimeout(120_000);

const ACCOUNTS = 'accounts:\n  fake: [personal, work]\n';
const FIVE_HOURS = { refuses: 'five_hour' };

async function configure(desk: Desk, text: string): Promise<void> {
  await Bun.write(path.join(desk.home, 'config.yaml'), text);
}

/** The account and the reason of each change, in their order. */
function readWays({ events }: Finished): readonly unknown[] {
  return events.flatMap((event) =>
    event.type === 'model_used' ? [[event.account, event.name, event.reason !== '']] : [],
  );
}

test('goes on with the next account in the same turn, and knows what it did', async () => {
  const desk = await createDesk();
  await configure(desk, ACCOUNTS);

  const done = await desk.run(
    ['run', 'do it'],
    [
      { args: { command: 'echo made by personal' }, tool: 'bash' },
      FIVE_HOURS,
      { repeat: 'account' },
    ],
  );
  const later = await desk.run(['run', 'and now', '--resume', 'latest'], [{ repeat: 'results' }]);

  expect(done).toMatchObject({ exitCode: 0, text: 'account work' });
  expect(readWays(done)).toStrictEqual([
    ['personal', 'scripted', false],
    ['work', 'scripted', true],
  ]);
  expect(later.text).toContain('made by personal');
});

test('uses only the accounts of the project, also at a limit', async () => {
  const desk = await createDesk();
  await configure(
    desk,
    `${ACCOUNTS}projects:\n  ${path.dirname(desk.repo)}:\n    accounts:\n      fake: [work]\n`,
  );

  const first = await desk.run(['run', 'do it'], [{ repeat: 'account' }]);
  const stopped = await desk.run(['run', 'do it'], [FIVE_HOURS, { repeat: 'account' }]);

  expect(first.text).toBe('account work');
  expect(stopped).toMatchObject({ exitCode: 1, text: '' });
  expect(readWays(stopped)).toStrictEqual([['work', 'scripted', false]]);
});

test('takes the same model with all accounts first, and then the next model of the name', async () => {
  const desk = await createDesk();
  await configure(desk, `${ACCOUNTS}models:\n  best: [fake/scripted, fake/other]\n`);

  const done = await desk.run(
    ['run', 'do it', '--model', 'best'],
    [{ refuses: 'seven_day_opus' }, { refuses: 'seven_day_opus' }, { repeat: 'account' }],
  );

  expect(done.text).toBe('account personal');
  expect(readWays(done)).toStrictEqual([
    ['personal', 'scripted', false],
    ['work', 'scripted', true],
    ['personal', 'other', true],
  ]);
});

test('leaves out an account without a login', async () => {
  const desk = await createDesk();
  await configure(desk, ACCOUNTS);

  const done = await desk.run(['run', 'do it'], [{ refuses: 'login' }, { repeat: 'account' }]);

  expect(done.text).toBe('account work');
  expect(JSON.stringify(done.events)).toContain('udon login fake --name personal');
});

test('says when to go on when no account is free, and goes back to the first one then', async () => {
  const desk = await createDesk();
  await configure(desk, ACCOUNTS);
  await using screen = await desk.open([
    { refuses: 'five_hour', seconds: 8 },
    { refuses: 'five_hour', seconds: 1000 },
    { repeat: 'account' },
  ]);

  await screen.waitFor('What should we make?');
  await screen.press('do it\r');
  await screen.waitFor('Send a message after');
  await Bun.sleep(9000);
  await screen.press('go on\r');

  await screen.waitFor('account personal');

  // The status line follows with its next picture.
  await expect(screen.waitFor('scripted · personal')).resolves.toContain('account personal');
});

test('takes the names of models from the project, and leaves out what is not connected', async () => {
  const desk = await createDesk();
  await desk
    .file('.udon/config.yaml')
    .write('models:\n  ours: [deepseek/deepseek-chat, fake/other]\n');

  const done = await desk.run(['run', 'hi', '--model', 'ours'], [{ text: 'Hello' }]);
  const unknown = await desk.run(['run', 'hi', '--model', 'theirs'], []);

  expect(done.text).toBe('Hello');
  expect(readWays(done)).toStrictEqual([[null, 'other', true]]);
  expect(unknown.exitCode).toBe(1);
  expect(unknown.problem).toContain('Your names: ours.');
});

test('sends the work of a project with its own accounts to no other provider', async () => {
  await using server = startModelServer('');
  const desk = await createDesk();
  await desk.tell(['connect', 'mine', server.url], '');
  const models = 'models:\n  best: [fake/scripted, mine/small-model]\n';
  const own = `projects:\n  ${desk.repo}:\n    accounts:\n      fake: [work]\n`;
  const args = ['run', 'do it', '--model', 'best'];

  await configure(desk, models);
  const open = await desk.run(args, [FIVE_HOURS]);
  await configure(desk, models + own);
  const closed = await desk.run(args, [FIVE_HOURS]);
  const named = await desk.run(['run', 'hi', '--model', 'mine/small-model'], []);
  await configure(desk, `${models}${own}      mine: [default]\n`);
  const allowed = await desk.run(args, [FIVE_HOURS]);

  expect([open.text, closed.text, allowed.text]).toStrictEqual([
    'Hello from the server',
    '',
    'Hello from the server',
  ]);
  expect(JSON.stringify(closed.events)).toContain('leaves it out');
  expect(named.problem).toContain('its own accounts');
});

test('takes an empty or a missing list of a project for no permission', async () => {
  const desk = await createDesk();
  const project = `projects:\n  ${desk.repo}:`;

  await configure(desk, `${project}\n    accounts: {}\n`);
  const empty = await desk.run(['run', 'hi'], [{ text: 'Hello' }]);
  await configure(desk, `${project} {}\n`);
  const missing = await desk.run(['run', 'hi'], [{ text: 'Hello' }]);

  expect([empty.exitCode, missing.exitCode]).toStrictEqual([1, 1]);
  expect(empty.problem).toContain('its own accounts');
  expect(missing.problem).toContain('accounts');
});

test('does not let a project change what a name of the developer means', async () => {
  const desk = await createDesk();
  await desk
    .file('.udon/config.yaml')
    .write('models:\n  best: [fake/other]\n  ours: [fake/other]\n');
  await configure(desk, `${ACCOUNTS}models:\n  best: [fake/scripted]\n`);

  const best = await desk.run(['run', 'hi', '--model', 'best'], [{ text: 'Hello' }]);
  const ours = await desk.run(['run', 'hi', '--model', 'ours'], [{ text: 'Hello' }]);

  expect(readWays(best)).toStrictEqual([['personal', 'scripted', false]]);
  expect(readWays(ours)).toStrictEqual([['personal', 'other', true]]);
  expect(JSON.stringify(ours.events)).toContain('The project gives the name');
});
