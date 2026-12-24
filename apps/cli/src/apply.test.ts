import { describe, expect, it, setDefaultTimeout } from 'bun:test';

import { createDesk } from './desk.fixture.ts';
import type { Desk } from './desk.fixture.ts';
import type { UdonScreen } from './terminal.fixture.ts';

// Each test runs two sessions with the real command, also on a busy computer.
setDefaultTimeout(120_000);

const ENTER = '\r';
const LOCAL = ['--sandbox', 'local:folder'] as const;

/** Opens a session in a copy, next to one that has the project, and lets its agent run a command. */
async function workInCopy(desk: Desk, command: string): Promise<AsyncDisposableStack & Copy> {
  const stack = new AsyncDisposableStack();
  const first = stack.use(await desk.open([{ text: 'Hello.' }], LOCAL));
  await first.waitFor('What should we make?');
  await first.press(`hi${ENTER}`);
  await first.waitFor('Hello.');
  const screen = stack.use(
    await desk.open([{ args: { command }, tool: 'bash' }, { text: 'Done.' }], LOCAL),
  );
  await screen.waitFor('What should we make?');
  await screen.press(`work${ENTER}`);
  await screen.waitFor('What is next?');
  return Object.assign(stack, { screen });
}

interface Copy {
  readonly screen: UdonScreen;
}

describe('/apply', () => {
  it('shows the work of a copy and then brings it to the project', async () => {
    const desk = await createDesk();
    await desk.file('old.txt').write('old\n');
    await desk.file('name.txt').write('one\n');
    await using copy = await workInCopy(
      desk,
      'echo two > name.txt; echo new > new.txt; rm old.txt',
    );

    await copy.screen.press(`/apply${ENTER}`);
    const shown = await copy.screen.waitFor('enter brings all');
    const before = await desk.file('name.txt').text();
    await copy.screen.press(ENTER);
    await copy.screen.waitFor('Your project has 3 files from this copy now.');

    expect(shown).toMatch(/name\.txt\s+changed\s+\+1 -1/u);
    expect(before).toBe('one\n');
    await expect(desk.file('name.txt').text()).resolves.toBe('two\n');
    await expect(desk.file('new.txt').text()).resolves.toBe('new\n');
    await expect(desk.file('old.txt').exists()).resolves.toBe(false);
  });

  it('keeps what the developer changed in the meantime', async () => {
    const desk = await createDesk();
    await desk.file('both.txt').write('1\n2\n3\n4\n5\n6\n7\n');
    await desk.file('same.txt').write('old\n');
    await using copy = await workInCopy(
      desk,
      String.raw`printf '1\n2\n3\n4\n5\n6\nagent\n' > both.txt; echo agent > same.txt`,
    );
    await desk.file('both.txt').write('mine\n2\n3\n4\n5\n6\n7\n');
    await desk.file('same.txt').write('mine\n');

    await copy.screen.press(`/apply${ENTER}`);
    await copy.screen.waitFor('yours stays');
    await copy.screen.press(ENTER);
    await copy.screen.waitFor('yours stayed: same.txt');
    await copy.screen.press(`/apply${ENTER}`);
    const again = await copy.screen.waitFor('yours stays');

    expect(again).toContain('same.txt');
    await expect(desk.file('both.txt').text()).resolves.toBe('mine\n2\n3\n4\n5\n6\nagent\n');
    await expect(desk.file('same.txt').text()).resolves.toBe('mine\n');
  });

  it('writes nothing over a private file, and brings the rest', async () => {
    const desk = await createDesk();
    await using copy = await workInCopy(desk, 'echo agent > key.txt; echo new > new.txt');
    await desk.file('.gitignore').write('key.txt\n');
    await desk.file('key.txt').write('secret\n');

    await copy.screen.press(`/apply${ENTER}`);
    await copy.screen.waitFor('enter brings all');
    await copy.screen.press(ENTER);
    await copy.screen.waitFor('in the way of these: key.txt');

    await expect(desk.file('key.txt').text()).resolves.toBe('secret\n');
    await expect(desk.file('new.txt').text()).resolves.toBe('new\n');
  });

  it('writes nothing when the project changed after the look', async () => {
    const desk = await createDesk();
    await desk.file('name.txt').write('one\n');
    await using copy = await workInCopy(desk, 'echo two > name.txt; echo new > new.txt');

    await copy.screen.press(`/apply${ENTER}`);
    await copy.screen.waitFor('enter brings all');
    await desk.file('name.txt').write('mine now\n');
    await copy.screen.press(ENTER);
    await copy.screen.waitFor('Udon wrote nothing');

    await expect(desk.file('name.txt').text()).resolves.toBe('mine now\n');
    await expect(desk.file('new.txt').exists()).resolves.toBe(false);
  });

  it('says when the session works in the project itself', async () => {
    const desk = await createDesk();
    await using screen = await desk.open([]);
    await screen.waitFor('What should we make?');

    await screen.press(`/apply${ENTER}`);

    await expect(screen.waitFor('so it has all files.')).resolves.toContain(
      'works in your project itself',
    );
  });
});
