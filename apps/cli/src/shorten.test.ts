import { expect, setDefaultTimeout, test } from 'bun:test';

import { createDesk } from './desk.fixture.ts';
import type { Desk, Finished } from './desk.fixture.ts';

// Three runs of Udon with a full conversation need more than the usual time on a busy computer.
setDefaultTimeout(120_000);

const PARTS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];
const READS = PARTS.map((part) => ({ args: { path: `${part}.txt` }, tool: 'read' }));
const LINE = `${'word '.repeat(80)}\n`;

test('a long conversation loses its old results, and the agent still knows what was said', async () => {
  const { desk, events } = await openLongTalk();

  const said = await desk.run(['resume', 'again'], [{ repeat: 'messages' }]);
  const results = await desk.run(['resume', 'once more'], [{ repeat: 'results' }]);

  expect(events).toContainEqual({ type: 'shortened' });
  expect(said.text).toContain('The owner wants blue walls');
  expect(results.text).not.toContain('start of part 1.');
});

test('the agent can look up what was cut', async () => {
  const { desk } = await openLongTalk();

  const { text } = await desk.run(
    ['resume', 'again'],
    [{ args: { query: 'start of part 1' }, tool: 'tuck_recall' }, { repeat: 'results' }],
  );

  expect(text).toContain('start of part 1.');
});

test('a cut brings no text of this computer into the conversation', async () => {
  const desk = await createDesk();
  await writeParts(desk);

  // The file changes behind the agent. In a sandbox, the same path here can be a private file.
  const { events, text } = await desk.run(
    ['run', 'Read all parts.'],
    [
      { args: { content: 'mine', path: 'note.txt' }, tool: 'write' },
      { args: { command: 'echo etavirp | rev > note.txt' }, tool: 'bash' },
      ...READS,
      { repeat: 'messages' },
    ],
  );

  expect(events).toContainEqual({ type: 'shortened' });
  expect(text).not.toContain('private');
});

test('the developer still sees the part that was cut', async () => {
  const { desk } = await openLongTalk();
  await desk.run(['resume', 'again'], [{ text: 'Ok' }]);

  await using screen = await desk.open([], ['--continue']);
  const shown = await screen.waitFor('I read all parts.');
  await screen.press('\u0003');
  await screen.exited;

  expect(shown).toContain('again');
});

/** The fake model reads 128,000 tokens at most, and these files fill it. */
async function writeParts(desk: Desk): Promise<void> {
  await Promise.all(
    PARTS.map(async (part) =>
      desk.file(`${part}.txt`).write(`The start of part ${part}.\n${LINE.repeat(120)}`),
    ),
  );
}

async function openLongTalk(): Promise<{
  readonly desk: Desk;
  readonly events: Finished['events'];
}> {
  const desk = await createDesk();
  await writeParts(desk);
  const { events } = await desk.run(
    ['run', 'The owner wants blue walls. Read all parts.'],
    [...READS, { text: 'I read all parts.' }],
  );
  return { desk, events };
}
