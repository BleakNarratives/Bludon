import { expect, setDefaultTimeout, test } from 'bun:test';

import { readSandboxes, removeSandboxes } from './containers.fixture.ts';
import { createDesk } from './desk.fixture.ts';
import { ENTER, moveTo } from './move.fixture.ts';

setDefaultTimeout(240_000);

const SYSTEM = { args: { command: 'uname -s >> systems.txt' }, tool: 'bash' } as const;

test.skipIf(Bun.which('docker') === null || process.platform === 'linux')(
  'moves a session from the folder to a container and back',
  async () => {
    const desk = await createDesk();
    await using screen = await desk.open([SYSTEM, { text: 'Done.' }], ['--sandbox', 'none']);
    await screen.waitFor('What should we make?');
    await screen.press(`go${ENTER}`);
    await screen.waitFor('Done.');
    await screen.waitFor('What is next?');

    await moveTo(screen, 'Docker');
    await screen.waitFor('local · docker');
    await screen.press(`go${ENTER}`);
    await screen.waitFor('Done.', 2);
    await screen.waitFor('What is next?');
    await moveTo(screen, 'Your folder');
    await screen.waitFor('your folder, no sandbox');
    await screen.press(`go${ENTER}`);
    await screen.waitFor('Done.', 3);
    const left = readSandboxes(desk);
    await removeSandboxes(desk);

    await expect(desk.file('systems.txt').text()).resolves.toBe('Darwin\nLinux\nDarwin\n');
    expect(left).toStrictEqual(['']);
  },
);
