import { expect, setDefaultTimeout, test } from 'bun:test';
import path from 'node:path';

import { createDesk } from './desk.fixture.ts';
import type { Desk } from './desk.fixture.ts';

// Each test runs the real command, also on a busy computer.
setDefaultTimeout(120_000);

const ENTER = '\r';
const RESULTS = { repeat: 'results' } as const;

async function choose(name: string): Promise<Desk> {
  const desk = await createDesk();
  await Bun.write(path.join(desk.home, 'config.yaml'), `search: ${name}\n`);
  return desk;
}

test.each(['exa', 'tavily', 'brave', 'firecrawl', 'parallel', 'perplexity', 'serper'])(
  'a search with %s and without a key says how to get one',
  async (name) => {
    const desk = await choose(name);

    const { text } = await desk.run(
      ['run', 'look'],
      [{ args: { search: [{ query: 'udon' }] }, tool: 'web' }, RESULTS],
    );

    expect(text).toContain(`udon login ${name}`);
  },
);

test('with a search that reads no pages, the agent learns that it can only search', async () => {
  const desk = await choose('brave');

  const { text } = await desk.run(
    ['run', 'look'],
    [{ args: { read: ['https://bun.sh/'] }, tool: 'web' }, RESULTS],
  );

  expect(text).toContain('search: missing');
});

test('the wizard suggests the search that has a key', async () => {
  const desk = await createDesk();
  await Bun.write(path.join(desk.home, 'tavily.key'), 'a-key');
  await using screen = await desk.open([], ['init']);
  for (const step of [
    'Pour it in',
    'how it looks',
    'Drop them in',
    'one agent or a fleet',
    'Udon decides',
  ]) {
    await screen.waitFor(step);
    await screen.press(ENTER);
  }

  await expect(screen.waitFor('Sprinkle them on')).resolves.toMatch(/Web search +Tavily/u);
});
