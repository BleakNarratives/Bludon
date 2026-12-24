import { realpath } from 'node:fs/promises';

import { clean, describeEnvironment } from '@udon/events';
import { proveEnvironment } from '@udon/session';

import { findHome, listSandboxes, nameSandbox } from './home.ts';
import { createRecipeDialog } from './recipe-dialog.ts';
import { createRemoteDialog } from './remote-dialog.ts';

/** Shows if the recipe of this project works in an empty sandbox. Gives the exit code. */
export async function showEnvironment(sandbox: string | undefined): Promise<number> {
  const home = findHome();
  const output = createOutput();
  const tell = (text: string): void => {
    output.end();
    process.stdout.write(`\n${clean(text)}\n`);
  };
  const isGood = await proveEnvironment({
    dialog: createRecipeDialog(),
    home,
    onNews: (news) => {
      // The output is on the screen already.
      tell(describeEnvironment({ ...news, reason: '', type: 'environment' }).trimEnd());
    },
    onOutput: output.write,
    onRemote: createRemoteDialog(),
    onStage: tell,
    repo: await realpath(process.cwd()),
    sandbox: nameSandbox(sandbox) ?? 'local',
    sandboxes: listSandboxes(home),
  });
  tell(isGood ? 'The environment works.' : 'The environment does not work yet.');
  return isGood ? 0 : 1;
}

function print(text: string): void {
  // A progress bar goes back to the start of its line.
  process.stdout.write(clean(text.replaceAll(/\r+\n?/gu, '\n')));
}

interface Output {
  readonly write: (chunk: Buffer) => void;
  /** Prints a last line that has no end. */
  readonly end: () => void;
}

/**
 * Prints what the commands in the sandbox say. A recipe can come from somebody else, so its output
 * must not control the terminal. Whole lines only, because a chunk can end inside of a character.
 */
function createOutput(): Output {
  let decoder = new TextDecoder();
  let rest = '';
  return {
    end: () => {
      print(rest + decoder.decode());
      decoder = new TextDecoder();
      rest = '';
    },
    write: (chunk) => {
      rest += decoder.decode(chunk, { stream: true });
      const end = rest.lastIndexOf('\n') + 1;
      print(rest.slice(0, end));
      rest = rest.slice(end);
    },
  };
}
