import { describe, expect, it, setDefaultTimeout } from 'bun:test';

import type { UdonEvent } from '@udon/events';

import { removeSandboxes, waitForState } from './containers.fixture.ts';
import { createDesk } from './desk.fixture.ts';
import type { Desk } from './desk.fixture.ts';
import { writeRecipe } from './recipe.fixture.ts';
import type { UdonScreen } from './terminal.fixture.ts';

// Saving an image takes long while other programs use the disk of the engine.
setDefaultTimeout(240_000);

const DOCKER = ['--sandbox', 'local:docker'] as const;
const VALUE = 'made-up-value-of-a-key';
/** The second line is longer than what a search shows of one. */
const LINES = ['a'.repeat(64), 'b'.repeat(400)];
const CTRL_R = '\u0012';
const ESC = '\u001B';
const RECIPE = `secrets: [SHOP_KEY]
install: { run: 'echo "install:$SHOP_KEY." > /opt/install' }
prepare: { run: 'echo "prepare:$SHOP_KEY." > /opt/prepare' }`;
/** The length shows that the value is there, because Udon hides the value itself. */
const COUNT = {
  args: { command: 'echo "it has $(printf %s "$SHOP_KEY" | wc -c) characters"' },
  tool: 'bash',
} as const;
const RESULTS = { repeat: 'results' } as const;

describe.skipIf(Bun.which('docker') === null)('a secret of the developer', () => {
  it('reaches the commands but not the install, and the agent sees only its name', async () => {
    const desk = await createShop();
    const half = VALUE.length / 2;

    await using screen = await desk.open(
      [
        COUNT,
        bash('cat /opt/install /opt/prepare; ls -a; echo "$SHOP_KEY" > copy.txt'),
        bash(
          `printf "\${SHOP_KEY:0:${half}}"; sleep 0.3; echo "\${SHOP_KEY:${half}}, in two parts"`,
        ),
        { args: { path: 'copy.txt' }, tool: 'read' },
        { text: 'It is over' },
      ],
      DOCKER,
    );
    const asked = await startWork(screen);
    await screen.press(CTRL_R);
    const shown = await screen.waitFor('It is over');
    await leave(screen);
    const { text } = await desk.run(['resume', 'again'], [RESULTS]);
    await removeSandboxes(desk);

    expect(asked + shown).not.toContain(VALUE);
    expect(readLines(text)).toStrictEqual([
      `it has ${VALUE.length} characters`,
      'install:.',
      'prepare:[SHOP_KEY].',
      '[SHOP_KEY], in two parts',
    ]);
    expect(text.split('\n')).not.toContain('.env');
    expect(text).not.toContain(VALUE);
    await expect(desk.file('copy.txt').text()).resolves.toBe(`${VALUE}\n`);
  });

  it('with several lines stays hidden in each way to look at a file', async () => {
    const desk = await createShop();
    await desk.file('.env').write(`SHOP_KEY="${LINES.join('\n')}"\n`);

    await using screen = await desk.open(
      [
        bash('echo "$SHOP_KEY" > key.txt; sed -n 2p key.txt'),
        { args: { find: [{ pattern: 'b' }], read: [{ file: 'key.txt' }] }, tool: 'search' },
        { text: 'It is over' },
      ],
      DOCKER,
    );
    await startWork(screen);
    await screen.press(CTRL_R);
    await screen.waitFor('It is over');
    await leave(screen);
    const { text } = await desk.run(['resume', 'again'], [RESULTS]);
    await removeSandboxes(desk);

    expect(text).toContain('1: [SHOP_KEY]');
    expect(text).toContain('key.txt:2:[SHOP_KEY]');
    expect(text).not.toMatch(/a{20}|b{20}/u);
  });

  it('waits for a new yes after the recipe changed, and the work goes on', async () => {
    const desk = await createShop();
    await allow(desk);
    await writeRecipe(desk, `${RECIPE}\ncheck: echo sent away`);

    await using screen = await desk.open(
      [COUNT, { text: 'First is over' }, COUNT, RESULTS],
      DOCKER,
    );
    await startWork(screen);
    const asked = await screen.waitFor('+4 check: echo sent away');
    await screen.waitFor('First is over');
    await screen.press(CTRL_R);
    await screen.waitUntilGone('Give the recipe your secrets?');
    await screen.press('again\r');
    await screen.waitFor(`it has ${VALUE.length} characters`);
    await leave(screen);
    const { text } = await desk.run(['resume', 'again'], [RESULTS]);
    await removeSandboxes(desk);

    expect(asked).toContain('Give the recipe your secrets?');
    expect(text).toContain('it has 0 characters');
    expect(text).toContain(`it has ${VALUE.length} characters`);
  });

  it('stays out after a no, and Udon does not ask again', async () => {
    const desk = await createShop();
    await allow(desk);
    await writeRecipe(desk, `${RECIPE}\ncheck: echo sent away`);

    await using screen = await desk.open([COUNT, { text: 'Over' }, COUNT, RESULTS], DOCKER);
    await startWork(screen);
    await screen.press(ESC);
    await screen.waitUntilGone('Give the recipe your secrets?');
    await screen.waitFor('Over');
    await screen.press('again\r');
    const shown = await screen.waitFor('it has 0 characters', 2);
    await leave(screen);
    await removeSandboxes(desk);

    expect(shown).not.toContain('Give the recipe your secrets?');
  });

  it('is missing in a run that cannot ask, and Udon says why', async () => {
    const desk = await createShop();
    await allow(desk);
    const before = await desk.run(['run', ...DOCKER, 'work'], [COUNT, RESULTS]);
    await writeRecipe(desk, `${RECIPE}\ncheck: echo sent away`);

    const after = await desk.run(['run', ...DOCKER, 'work'], [COUNT, RESULTS]);
    await removeSandboxes(desk);

    expect(before.text).toContain(`it has ${VALUE.length} characters`);
    expect(after.text).toContain('it has 0 characters');
    expect(listFailures(after.events)).toStrictEqual(['the secrets SHOP_KEY']);
  });

  it('stays hidden in the old sandbox after the recipe names it no more', async () => {
    const desk = await createShop();
    await allow(desk);
    await writeRecipe(desk, 'check: exit 0');

    const { text } = await desk.run(['resume', 'again'], [bash('cat /opt/prepare'), RESULTS]);
    await removeSandboxes(desk);

    expect(text).toContain('prepare:[SHOP_KEY].');
    expect(text).not.toContain(VALUE);
  });

  it('is not in the image that the next sandbox starts from', async () => {
    const desk = await createShop();
    await allow(desk, async () => waitForState(desk));
    await writeRecipe(desk, RECIPE.replace(/^prepare.*$/mu, ''));

    const { text } = await desk.run(
      ['run', ...DOCKER, 'work'],
      [bash('cat /opt/install; test -e /opt/prepare || echo nothing else'), RESULTS],
    );
    await removeSandboxes(desk);

    expect(text).toContain('install:.');
    expect(text).toContain('nothing else');
  });
});

/** Gives what the commands of the first test print, without the other lines. */
function readLines(text: string): readonly string[] {
  return text
    .split('\n')
    .filter((line) => /^(?:it has|install:|prepare:|.*in two parts$)/u.test(line));
}

function listFailures(events: readonly UdonEvent[]): readonly string[] {
  return events
    .filter((event) => event.type === 'environment')
    .filter(({ state }) => state === 'failed')
    .map(({ title }) => title);
}

function bash(command: string): { args: { command: string }; tool: string } {
  return { args: { command }, tool: 'bash' };
}

async function createShop(): Promise<Desk> {
  const desk = await createDesk();
  await desk.file('.env').write(`SHOP_KEY=${VALUE}\n`);
  await writeRecipe(desk, RECIPE);
  return desk;
}

/** Says yes to the recipe as it is now. */
async function allow(desk: Desk, wait?: () => Promise<void>): Promise<void> {
  await using screen = await desk.open([COUNT, { text: 'It is ready' }], DOCKER);
  await startWork(screen);
  await screen.press(CTRL_R);
  await screen.waitFor('It is ready');
  await wait?.();
  await leave(screen);
}

/** Gives the question about the recipe. */
async function startWork(screen: UdonScreen): Promise<string> {
  await screen.waitFor('What should we make?');
  await screen.press('work\r');
  return screen.waitFor('SHOP_KEY   .env');
}

/** While the agent works, the first Ctrl+C only stops it. */
async function leave(screen: UdonScreen): Promise<void> {
  await screen.waitFor('What is next?');
  await screen.press('\u0003');
  await screen.exited;
}
