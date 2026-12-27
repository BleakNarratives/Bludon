import { describe, expect, it, setDefaultTimeout, test } from 'bun:test';
import path from 'node:path';

import type { FakeStep } from '@udon/model-fake';

import { createDesk } from './desk.fixture.ts';
import type { Desk } from './desk.fixture.ts';

// A browser needs some seconds for its first page.
setDefaultTimeout(120_000);

const ENTER = '\r';
const ESC = '\u001B';
const SHIFT_TAB = '\u001B[Z';
const RESULTS = { repeat: 'results' } as const;

/** A desk whose developer chose these. */
async function choose(config: string): Promise<Desk> {
  const desk = await createDesk();
  await Bun.write(path.join(desk.home, 'config.yaml'), config);
  return desk;
}

/** A page with a form, and all names that somebody sent with it. */
function servePage(): Disposable & { readonly names: string[]; readonly url: string } {
  const names: string[] = [];
  const server = Bun.serve({
    fetch: (request) => {
      const name = new URL(request.url).searchParams.get('name');
      if (name !== null) {
        names.push(name);
      }
      const form = '<form><input name="name" aria-label="Name"><button>Send</button></form>';
      return new Response(`<title>Bowls</title><p>${name ?? 'Nobody'} is here</p>${form}`, {
        headers: { 'content-type': 'text/html' },
      });
    },
    port: 0,
  });
  return {
    names,
    [Symbol.dispose]: () => {
      void server.stop(true);
    },
    url: server.url.href,
  };
}

function browse(...steps: Record<string, string>[]): FakeStep {
  return { args: { steps }, tool: 'browser' };
}

describe.skipIf(Bun.which('agent-browser') === null)('with agent-browser', () => {
  it('lets the agent use a page, and takes no text as an option', async () => {
    const desk = await choose('browser: agent-browser\n');
    using page = servePage();

    const { text } = await desk.run(
      ['run', 'try it'],
      [
        browse(
          { do: 'open', url: page.url },
          { do: 'look' },
          { do: 'fill', on: 'e1', text: '--headed -x' },
          { do: 'press', key: 'Enter' },
          { do: 'wait', text: 'is here' },
          { do: 'read' },
        ),
        RESULTS,
      ],
    );

    expect(text).toContain('Bowls');
    expect(page.names).toStrictEqual(['--headed -x']);
  });

  it.each(['file:///etc/hosts', 'chrome://settings'])('does not open %s', async (url) => {
    const desk = await choose('browser: agent-browser\n');

    const { text } = await desk.run(['run', 'look'], [browse({ do: 'open', url }), RESULTS]);

    expect(text).toContain('no address of a web page');
  });
});

test.each([
  ['browser: ardia', browse({ do: 'open', url: 'https://bun.sh/' }), 'Do this in the browser?'],
  [
    'computer: cua-driver',
    { args: { action: 'launch_app', input: { name: 'Calculator' } }, tool: 'computer' },
    'Do this in your programs?',
  ],
])('manual mode asks first with %s', async (config, step, question) => {
  const desk = await choose(`${config}\n`);
  await using screen = await desk.open([step, RESULTS]);
  await screen.waitFor('free mode');
  await screen.press(SHIFT_TAB);
  await screen.waitFor('auto mode');
  await screen.press(SHIFT_TAB);
  await screen.waitFor('manual mode');

  await screen.press(`go${ENTER}`);
  await screen.waitFor(question);
  await screen.press(ESC);

  await expect(screen.waitFor('What is next?')).resolves.toContain('said no to this step');
});

test('a search without a key says how to get one', async () => {
  const desk = await choose('search: exa\n');

  const { text } = await desk.run(
    ['run', 'look'],
    [{ args: { search: [{ query: 'udon' }] }, tool: 'web' }, RESULTS],
  );

  expect(text).toContain('udon login exa');
});

test('without a choice the agent reaches nothing', async () => {
  const desk = await createDesk();

  const { text } = await desk.run(
    ['run', 'look'],
    [{ args: { search: [{ query: 'udon' }] }, tool: 'web' }, RESULTS],
  );

  expect(text).toContain('web not found');
});

test('a name that Udon does not know stops the start', async () => {
  const desk = await choose('search: bing\n');

  const { exitCode, problem } = await desk.run(['run', 'look'], []);

  expect(exitCode).not.toBe(0);
  expect(problem).toContain('Udon knows only: exa, none');
});
