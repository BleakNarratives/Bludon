import { expect, test } from 'bun:test';

import type { BrowserProvider, BrowserStep } from '@udon/provider-api';

/** Each PNG starts so in Base64. */
const PNG = 'iVBORw0KGgo';

/** What every browser provider must do. A provider calls this in its own test file. */
export function testBrowserProvider(provider: BrowserProvider): void {
  testPages(provider);
  testLimits(provider);
  testSessions(provider);
}

function testPages(provider: BrowserProvider): void {
  test('fills a form and reads the answer, also with a text that looks like an option', async () => {
    await using page = open(provider);
    const seen = await page.run({ do: 'open', url: page.url }, { do: 'look' });

    await page.run(
      { do: 'fill', on: findName(seen.text, 'textbox "Name"'), text: '--help' },
      { do: 'select', on: findName(seen.text, 'combobox "Size"'), text: 'Large' },
      { do: 'click', on: findName(seen.text, 'button "Send"') },
      { do: 'wait', text: 'gets a bowl' },
    );
    const { text } = await page.run({ do: 'read' });

    expect(text).toContain('--help gets a bowl: Large');
  });

  test('presses keys and goes back', async () => {
    await using page = open(provider);
    const seen = await page.run({ do: 'open', url: page.url }, { do: 'look' });
    await page.run(
      { do: 'fill', on: findName(seen.text, 'textbox "Name"'), text: 'Ada' },
      { do: 'press', key: 'Enter' },
      { do: 'wait', text: 'Ada gets a bowl' },
      { do: 'scroll', to: 'down' },
      { do: 'back' },
      { do: 'wait', text: 'Nobody gets a bowl' },
    );

    const { text } = await page.run({ do: 'read' });

    expect(text).toContain('Nobody gets a bowl');
  });

  test('gives a picture of the page', async () => {
    await using page = open(provider);

    const { images } = await page.run({ do: 'open', url: page.url }, { do: 'screenshot' });

    const starts = images.map(({ data }) => data.slice(0, PNG.length));
    expect(starts).toStrictEqual([PNG]);
  });
}

function testLimits(provider: BrowserProvider): void {
  test('opens no file', async () => {
    await using page = open(provider);

    await expect(page.run({ do: 'open', url: import.meta.url })).rejects.toThrow(
      'no address of a web page',
    );
  });

  test('takes only the name of an element', async () => {
    await using page = open(provider);

    await expect(
      page.run({ do: 'open', url: page.url }, { do: 'click', on: 'e1 >> button' }),
    ).rejects.toThrow('no element');
  });

  test('stops at the first step that fails', async () => {
    await using page = open(provider);
    const next = `${page.url}?name=Late`;

    await expect(
      page.run(
        { do: 'open', url: page.url },
        { do: 'click', on: 'e999' },
        { do: 'open', url: next },
      ),
    ).rejects.toThrow('e999');
    expect(page.asked).not.toContain('Late');
  });
}

function testSessions(provider: BrowserProvider): void {
  test('keeps the pages of two sessions apart', async () => {
    await using first = open(provider);
    await using second = open(provider);
    await first.run({ do: 'open', url: `${first.url}?name=First` });
    await second.run({ do: 'open', url: `${first.url}?name=Second` });

    const { text } = await first.run({ do: 'read' });

    expect(text).toContain('First gets a bowl');
  });

  test('forgets the cookies of a session when it closes', async () => {
    await using page = open(provider);
    await page.run({ do: 'open', url: page.url });
    const before = await page.run({ do: 'open', url: page.url }, { do: 'read' });

    await page.close();
    const after = await page.run({ do: 'open', url: page.url }, { do: 'read' });

    expect(before.text).toContain('Welcome back');
    expect(after.text).not.toContain('Welcome back');
  });
}

interface OpenPage extends AsyncDisposable {
  readonly url: string;
  /** All names that the page got. */
  readonly asked: readonly string[];
  readonly run: (...steps: readonly BrowserStep[]) => ReturnType<BrowserProvider['run']>;
  readonly close: () => Promise<void>;
}

/** A small page on this computer, and a session of the browser that ends with the test. */
function open(provider: BrowserProvider): OpenPage {
  const session = `t-${Bun.randomUUIDv7().slice(-6)}`;
  const asked: string[] = [];
  const server = Bun.serve({
    fetch: (request) => {
      const { searchParams } = new URL(request.url);
      const name = searchParams.get('name') ?? 'Nobody';
      asked.push(name);
      const known = request.headers.has('cookie') ? '<p>Welcome back</p>' : '';
      const size = searchParams.get('size') ?? 'none';
      return new Response(
        `<title>Bowls</title>${known}<p>${name} gets a bowl: ${size}</p><form><input name="name" aria-label="Name"><select name="size" aria-label="Size"><option>Small<option>Large</select><button>Send</button></form>`,
        { headers: { 'content-type': 'text/html', 'set-cookie': 'known=yes' } },
      );
    },
    port: 0,
  });
  const close = async (): Promise<void> => provider.close(session);
  return {
    asked,
    close,
    run: async (...steps) => provider.run(session, steps),
    [Symbol.asyncDispose]: async () => {
      await close();
      await server.stop(true);
    },
    url: server.url.href,
  };
}

/** The name of an element in a look, for example e5. */
function findName(look: string, element: string): string {
  const line = look.split('\n').find((one) => one.includes(element)) ?? '';
  return /ref=(?<ref>\w+)/u.exec(line)?.groups?.['ref'] ?? `nothing like ${element}`;
}
