import { expect, setDefaultTimeout, test } from 'bun:test';
import path from 'node:path';

import { createDesk } from './desk.fixture.ts';

// It runs the real command in a terminal, also on a busy computer.
setDefaultTimeout(120_000);

/** Where a font of one developer is, on each system. */
const FONTS = [
  'Library/Fonts',
  '.local/share/fonts',
  'AppData/Local/Microsoft/Windows/Fonts',
] as const;

test('shows icons when a font for them is installed', async () => {
  const desk = await createDesk();
  await Promise.all(
    FONTS.map(async (folder) =>
      Bun.write(path.join(desk.repo, '..', folder, 'HackNerdFont-Regular.ttf'), 'made-up'),
    ),
  );
  await using screen = await desk.open([]);

  const shown = await screen.waitFor('your folder, no sandbox');

  expect(shown).toContain('\uF07B your folder');
});
