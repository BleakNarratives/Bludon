import { expect, setDefaultTimeout, test } from 'bun:test';
import path from 'node:path';

import { createDesk } from './desk.fixture.ts';

// Each test runs the real command, also on a busy computer.
setDefaultTimeout(120_000);

const ENTER = '\r';
const BACKSPACE = '\u007F';
const PIXEL =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

/** A terminal pastes what somebody drops on it. */
function paste(text: string): string {
  return `\u001B[200~${text}\u001B[201~`;
}

test('a dropped image is a label, and the model gets the image itself', async () => {
  const desk = await createDesk();
  // It is in the temporary folder of the computer, as a new screenshot is.
  const image = path.join(path.dirname(desk.home), 'my shot (1).png');
  await Bun.write(image, Uint8Array.fromBase64(PIXEL));
  await using screen = await desk.open([{ repeat: 'messages' }]);
  await screen.waitFor('What should we make?');

  await screen.press('look at ');
  await screen.press(paste(image.replaceAll(/[ ()]/gu, String.raw`\$&`)));
  const typed = await screen.waitFor('look at [my shot (1).png]');
  await Bun.file(image).delete();
  await screen.press(ENTER);
  const answered = await screen.waitFor('What is next?');

  expect(typed).not.toContain(path.dirname(image));
  expect(answered).toContain('[image]');
});

test('one key deletes the label of a file, and other text stays as it is', async () => {
  const desk = await createDesk();
  await desk.file('src/add.ts').write('');
  await using screen = await desk.open([{ repeat: 'messages' }]);
  await screen.waitFor('What should we make?');

  const repo = path.join(path.dirname(desk.home), 'repo');
  await screen.press(paste(`${repo}/src/add.ts '${repo}/README.md'`));
  await screen.waitFor('[add.ts] [README.md]');
  await screen.press(BACKSPACE);
  await screen.press(BACKSPACE);
  await screen.waitUntilGone('[README.md]');
  await screen.press(paste('and /no/such/file'));
  await screen.press(ENTER);

  const answered = await screen.waitFor('What is next?');
  expect(answered).toContain('[add.ts] and /no/such/file');
  expect(answered).toContain('./src/add.ts');
});

test('an image reaches an agent that works', async () => {
  const desk = await createDesk();
  const image = path.join(path.dirname(desk.home), 'shot.png');
  await Bun.write(image, Uint8Array.fromBase64(PIXEL));
  await using screen = await desk.open([
    { args: { command: 'sleep 2' }, tool: 'bash' },
    { repeat: 'messages' },
  ]);
  await screen.waitFor('What should we make?');

  await screen.press(`start${ENTER}`);
  await screen.waitFor('runs sleep 2');
  await screen.press(paste(image));
  await screen.waitFor('[shot.png]');
  await screen.press(ENTER);

  await expect(screen.waitFor('What is next?')).resolves.toContain('[image]');
});

test('an image of the project has a path that is right in a sandbox too', async () => {
  const desk = await createDesk();
  await desk.file('assets/logo.png').write(Uint8Array.fromBase64(PIXEL));
  await using screen = await desk.open([{ repeat: 'messages' }]);
  await screen.waitFor('What should we make?');

  await screen.press(paste(path.join(path.dirname(desk.home), 'repo/assets/logo.png')));
  await screen.waitFor('[logo.png]');
  await screen.press(ENTER);
  const answered = await screen.waitFor('What is next?');

  expect(answered).toContain('[image]');
  expect(answered).toContain('./assets/logo.png');
});
