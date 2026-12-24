import { describe, expect, it, setDefaultTimeout } from 'bun:test';

import { createDesk } from './desk.fixture.ts';
import { ENTER } from './move.fixture.ts';

setDefaultTimeout(180_000);

const ESC = '\u001B';
const CTRL_R = '\u0012';
const QUESTION = 'Send this project to Sail?';

describe('a project and another computer', () => {
  it('sends nothing without a terminal, because nobody can say yes', async () => {
    const desk = await createDesk();

    const { exitCode, problem } = await desk.run(['run', '--sandbox', 'sail', 'hi'], []);

    expect(exitCode).toBe(1);
    expect(problem).toContain('The files of this project stay on this computer');
  });

  it('asks before the files go there, and remembers only a yes', async () => {
    const desk = await createDesk();
    await using screen = await desk.open([], ['--sandbox', 'sail']);
    await screen.waitFor('What should we make?');
    await screen.press(`hi${ENTER}`);
    const question = await screen.waitFor(QUESTION);
    await screen.press(ESC);
    await screen.waitFor('stay on this computer');
    await screen.press(`again${ENTER}`);
    await screen.waitFor(QUESTION);
    await screen.press(CTRL_R);
    // The next step needs a key, so nothing was sent.
    await screen.waitFor('Udon has no key for Sail');

    const { problem } = await desk.run(['run', '--sandbox', 'sail', 'hi'], []);

    expect(question).toContain('files that git ignores');
    expect(question).toContain('Stays there for 30 days');
    expect(problem).toContain('udon login sail');
  });
});
