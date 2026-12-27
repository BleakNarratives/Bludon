import { describe, expect, it, setDefaultTimeout } from 'bun:test';
import { readdir } from 'node:fs/promises';
import path from 'node:path';

import { linkPrograms } from './containers.fixture.ts';
import { createDesk, waitForFile } from './desk.fixture.ts';
import type { Desk } from './desk.fixture.ts';
import { ENTER, moveTo, openMachine, openPlaces } from './move.fixture.ts';
import { writeRecipe } from './recipe.fixture.ts';
import type { UdonScreen } from './terminal.fixture.ts';

// Each test runs the real command, also on a busy computer.
setDefaultTimeout(120_000);

const ESC = '\u001B';
const CTRL_R = '\u0012';
const LOCAL = ['--sandbox', 'local:folder'] as const;
const FOLDER = 'Your folder';
/** What the sync needs, and no engine. */
const PROGRAMS =
  'awk bash cat chmod cp cut dirname env find git grep head ls mkdir mktemp mv ps rm sed sh sleep sort tar touch tr uname wc xargs'.split(
    ' ',
  );

describe('moving a session', () => {
  it('goes on in the folder of the developer, with the files and the conversation', async () => {
    const desk = await createDesk();
    await using screen = await start(desk, 'echo one >> one.txt');

    const question = await moveTo(screen, FOLDER);
    await screen.waitFor('This session works in your folder now.');
    await screen.waitFor('no sandbox');
    const shown = await say(screen, 'again', 2);

    expect(question).toContain('No sandbox there');
    expect(shown).toContain('work');
    await expect(desk.file('one.txt').text()).resolves.toBe('one\none\n');
    await expect(listSandboxes(desk)).resolves.toBeEmpty();
  });

  it('stays in the new place after Udon starts again', async () => {
    const desk = await createDesk();
    await using screen = await start(desk, 'true');
    await moveTo(screen, FOLDER);
    await screen.waitFor('no sandbox');
    await leave(screen);

    const { events } = await desk.run(['resume', 'hi'], [{ text: 'Ok' }]);

    expect(events[0]).toMatchObject({ folder: desk.repo, isCopy: false, sandbox: null });
  });

  it('asks before it loses work that only the old sandbox has', async () => {
    const desk = await createDesk();
    await using screen = await start(desk, 'true');
    const [sandbox = ''] = await listSandboxes(desk);
    await Bun.write(path.join(desk.home, 'sandboxes', sandbox, 'files/late.txt'), '1');

    await moveTo(screen, FOLDER);
    const shown = await screen.waitFor('The old sandbox still has work');
    await screen.press(ESC);
    await screen.waitUntilGone('The old sandbox still has work');
    const kept = await listSandboxes(desk);
    // The machine shows when the session is open again in its old place, so the late file is out.
    await openMachine(screen);
    await screen.waitFor('servers');

    expect(shown).toContain('late.txt');
    expect(kept).toStrictEqual([sandbox]);
    await waitForFile(desk.file('late.txt'));
    await expect(desk.file('late.txt').text()).resolves.toBe('1');
  });

  it('deletes that work after a yes', async () => {
    const desk = await createDesk();
    await using screen = await start(desk, 'true');
    const [sandbox = ''] = await listSandboxes(desk);
    await Bun.write(path.join(desk.home, 'sandboxes', sandbox, 'files/late.txt'), '1');

    await moveTo(screen, FOLDER);
    await screen.waitFor('The old sandbox still has work');
    await screen.press(CTRL_R);
    await screen.waitFor('no sandbox');

    await expect(listSandboxes(desk)).resolves.toBeEmpty();
    await expect(desk.file('late.txt').exists()).resolves.toBe(false);
  });

  it('goes on in the copy when another session has the project', async () => {
    const desk = await createDesk();
    await using first = await start(desk, 'true');
    await using second = await start(desk, 'echo two >> two.txt');

    await moveTo(second, FOLDER);
    await second.waitFor('no sandbox');
    await say(second, 'again', 2);
    const before = await desk.file('two.txt').exists();
    await second.press(`/apply${ENTER}`);
    await second.waitFor('enter brings all');
    await second.press(ENTER);
    await second.waitFor('Your project has 1 file from this copy now.');

    expect(before).toBe(false);
    await expect(desk.file('two.txt').text()).resolves.toBe('two\ntwo\n');
    await expect(first.waitFor('Done.')).resolves.not.toContain('two.txt');
  });

  it('stays where it was when the new place does not open', async () => {
    const desk = await createDesk();
    await using screen = await start(desk, 'echo one >> one.txt');
    const before = await listSandboxes(desk);
    // With a key, the place looks ready. Nobody reads the key before the yes.
    await Bun.write(path.join(desk.home, 'sail.key'), 'made-up');

    await moveTo(screen, 'Sail');
    await screen.waitFor('Send this project to Sail?');
    const waiting = await screen.waitFor('moves to Sail');
    await screen.press(ESC);
    await screen.waitFor('stay on this computer');
    await screen.waitUntilGone('moves to Sail');
    await say(screen, 'again', 2);

    expect(waiting).not.toContain('esc stops');
    await expect(listSandboxes(desk)).resolves.toStrictEqual(before);
    await expect(desk.file('one.txt').text()).resolves.toBe('one\none\n');
  });

  it('shows what is ready, and what the others need', async () => {
    const desk = await createDesk(undefined, await linkPrograms(...PROGRAMS));
    await using screen = await start(desk, 'true');

    const shown = await openPlaces(screen);
    await screen.press('Docker');
    await screen.press(ENTER);
    const told = await screen.waitFor('Docker is not installed on this computer.');
    await screen.press(ESC);
    await openPlaces(screen);
    await screen.press('Sail');
    await screen.press(ENTER);
    await screen.waitFor('Key of your Sail account');
    await screen.press(ENTER);
    await screen.waitFor('The key is empty.');
    await screen.press(ESC);
    const back = await screen.waitFor('Always open this project');

    expect(shown).toMatch(
      /This computer\s[^]*local:folder\s+in use\s[^]*Your folder\s+no wall\s[^]*Docker\s+not installed\s/u,
    );
    expect(shown).toMatch(/Another computer\s[^]*Sail\s+add a key\s/u);
    expect(told).toContain('Sandbox');
    expect(back).toContain('Another computer');
  });

  it('shows before the first message where the session will work', async () => {
    const desk = await createDesk();
    await using screen = await desk.open([], LOCAL);
    await screen.waitFor('What should we make?');

    const shown = await openPlaces(screen);

    expect(shown).toMatch(/local:folder\s+in use/u);
    expect(shown).toMatch(/Your folder\s+no wall/u);
  });

  it('starts the new sessions of a project where the developer wants them', async () => {
    const desk = await createDesk(undefined, await linkPrograms('git', 'sh', 'bash'));
    await writeRecipe(desk, 'check: exit 0');
    await using screen = await desk.open([], ['--sandbox', 'none']);
    await screen.waitFor('What should we make?');

    await openPlaces(screen);
    await screen.press('Always');
    await screen.press(ENTER);
    await screen.waitFor('new sessions open here from now on');
    const { events } = await desk.run(['run', 'hi'], [{ text: 'Ok' }]);

    // Without this choice, the recipe asks for a container, and no engine is here.
    expect(events[0]).toMatchObject({ sandbox: null });
  });
});

/** Opens a session in a sandbox. Its agent runs the command in each turn, also after a move. */
async function start(desk: Desk, command: string): Promise<UdonScreen> {
  // The model starts its answers again when the session opens again.
  const screen = await desk.open([{ args: { command }, tool: 'bash' }, { text: 'Done.' }], LOCAL);
  await screen.waitFor('What should we make?');
  await say(screen, 'work', 1);
  return screen;
}

/** Gives what the screen shows after so many answers. */
async function say(screen: UdonScreen, message: string, answers: number): Promise<string> {
  await screen.press(`${message}${ENTER}`);
  await screen.waitFor('Done.', answers);
  return screen.waitFor('What is next?');
}

async function leave(screen: UdonScreen): Promise<void> {
  await screen.press('\u0003');
  await screen.exited;
}

async function listSandboxes(desk: Desk): Promise<readonly string[]> {
  return readdir(path.join(desk.home, 'sandboxes'));
}
