import { expect, setDefaultTimeout, test } from 'bun:test';

import { createDesk } from './desk.fixture.ts';
import { startModelServer } from './model-server.fixture.ts';

// Each test starts the real command several times, also on a busy computer.
setDefaultTimeout(120_000);

/** Pi would run a key like this one, or fill in the variable. */
const STRANGE_KEY = '!echo $HOME';

test.each(['openai', 'anthropic'])('works with any API that is compatible with %s', async (api) => {
  await using server = startModelServer(STRANGE_KEY);
  const desk = await createDesk();

  const connected = await desk.tell(['connect', 'mine', server.url, '--api', api], STRANGE_KEY);
  const models = await desk.tell(['models', 'mine'], '');
  const { text } = await desk.run(['run', 'hi', '--model', 'mine/small-model'], []);

  expect(connected).toMatchObject({ exitCode: 0 });
  expect(models.shown).toBe('mine/small-model\n');
  expect(text).toBe('Hello from the server');
});

test('works with a server that needs no key, until the developer removes it', async () => {
  await using server = startModelServer('');
  const desk = await createDesk();

  await desk.tell(['connect', 'mine', server.url], '');
  const before = await desk.run(['run', 'hi', '--model', 'mine/small-model'], []);
  await desk.tell(['logout', 'mine'], '');
  const after = await desk.run(['run', 'hi', '--model', 'mine/small-model'], []);

  expect(before.text).toBe('Hello from the server');
  expect(after.exitCode).toBe(1);
  expect(after.problem).toContain('udon login');
});

test('keeps nothing when the server refuses the key', async () => {
  await using server = startModelServer('right');
  const desk = await createDesk();

  const refused = await desk.tell(['connect', 'mine', server.url], 'wrong');
  const again = await desk.tell(['connect', 'mine', server.url], 'right');

  expect(refused.exitCode).toBe(1);
  expect(refused.shown).toContain('401');
  expect(again.exitCode).toBe(0);
});

test('lists the models of a provider after a sign-in with a key', async () => {
  const desk = await createDesk();

  const before = await desk.run(['run', 'hi', '--model', 'deepseek/deepseek-chat'], []);
  await desk.tell(['login', 'deepseek'], 'a-key');
  const models = await desk.tell(['models'], '');
  await desk.tell(['logout', 'deepseek'], '');
  const after = await desk.tell(['models'], '');

  expect(before.exitCode).toBe(1);
  expect(models.shown).toContain('deepseek/');
  expect(after.shown).not.toContain('deepseek/');
});

test('gives the key to no other address when the server points to one', async () => {
  await using target = startModelServer('');
  using server = Bun.serve({
    fetch: () => Response.redirect(`${target.url}/models`),
    port: 0,
  });
  const desk = await createDesk();

  const { exitCode } = await desk.tell(['connect', 'mine', server.url.href], 'a-key');

  expect(exitCode).toBe(1);
});

test('does not let the model names of a server control the terminal', async () => {
  using server = Bun.serve({
    fetch: () => Response.json({ data: [{ id: 'small\u001B[2J-model' }] }),
    port: 0,
  });
  const desk = await createDesk();

  const { shown } = await desk.tell(['connect', 'mine', server.url.href], '');

  expect(shown).toContain('model');
  expect(shown).not.toContain('\u001B');
});
