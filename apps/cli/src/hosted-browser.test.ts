import { expect, setDefaultTimeout, test } from 'bun:test';
import path from 'node:path';

import { createDesk } from './desk.fixture.ts';

setDefaultTimeout(60_000);

test.each(['http://localhost:3000', 'http://192.168.1.1', 'http://printer.local'])(
  'a hosted browser does not open %s, and says why',
  async (url) => {
    const desk = await createDesk();
    await Bun.write(path.join(desk.home, 'config.yaml'), 'browser: steel\n');

    const { events } = await desk.run(
      ['run', 'try it'],
      [{ args: { steps: [{ do: 'open', url }] }, tool: 'browser' }, { repeat: 'results' }],
    );

    expect(JSON.stringify(events)).toContain('this browser runs at a service on the internet');
  },
);

test('login takes the key of a hosted browser, and an empty one changes nothing', async () => {
  const desk = await createDesk();

  const { exitCode, shown } = await desk.tell(['login', 'steel'], '\n');

  expect(exitCode).not.toBe(0);
  expect(shown).toContain('The key is empty.');
  await expect(Bun.file(path.join(desk.home, 'steel.key')).exists()).resolves.toBe(false);
});
