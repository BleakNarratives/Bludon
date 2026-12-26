import { expect, setDefaultTimeout, test } from 'bun:test';

import { createDesk } from './desk.fixture.ts';
import { ENTER, findScreen, findText, share, SIGNATURE, startAgent } from './share.fixture.ts';

// Each test runs the real command, also on a busy computer.
setDefaultTimeout(120_000);

const ROOM = `## Contract
A lamp has a color.

## Part: lamp
Files: src/lamp.ts
Makes the lamp.
`;

test('an agent cannot choose in the panel of the modes that the developer opened', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([]);
  await using agent = await startAgent(desk);
  await share(screen);
  const id = await findScreen(agent);
  await screen.press(`/mode${ENTER}`);
  const click = findText(await screen.waitFor(' manual '), ' manual ');

  const answered = await agent.call('use_screen', { id, steps: [{ click }] });

  expect(answered).toContain('only the developer can answer it');
  await expect(screen.waitFor('free mode')).resolves.toContain(' manual ');
});

test.each([
  ['/clean', 'Old sessions that hold work'],
  ['/sandbox', 'Always open this project'],
  ['/model', 'Models'],
  ['/sessions', 'Sessions of this folder'],
  ['/agents', 'Each task gets an agent of its own'],
])('an agent can read and close what %s opens, but not use it', async (command, shows) => {
  const desk = await createDesk();
  await using screen = await desk.open([{ text: 'Hi.' }]);
  await using agent = await startAgent(desk);
  await share(screen);
  const id = await findScreen(agent);
  await screen.press(`${command}${ENTER}`);
  await screen.waitFor(shows);

  const used = await agent.call('use_screen', { id, steps: [{ press: 'enter' }] });
  await agent.call('use_screen', { id, steps: [{ press: 'escape' }] });

  expect(used).toContain('only the developer can answer it');
  await expect(screen.waitUntilGone(shows)).resolves.toContain('What should we make?');
});

test('what an agent writes in the view of a room says who wrote it', async () => {
  const desk = await createDesk();
  await using screen = await desk.open([
    { text: ROOM },
    { does: { text: 'a red lamp '.repeat(300), tokensPerSecond: 60 }, part: 'lamp' },
  ]);
  await using agent = await startAgent(desk);
  await share(screen);
  const id = await findScreen(agent);
  await screen.press(`/room make a lamp${ENTER}`);
  await screen.waitFor('ctrl+x stops lamp');

  await agent.call('use_screen', { id, steps: [{ type: 'paint it red' }, { press: 'enter' }] });

  await expect(screen.waitFor(SIGNATURE)).resolves.toContain('paint it red');
});
