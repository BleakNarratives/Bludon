import { realpath } from 'node:fs/promises';

import { describeEnvironment } from '@udon/events';
import { proveEnvironment } from '@udon/session';

import { chooseSandbox, findHome, listSandboxes } from './home.ts';

/** Shows if the recipe of this project works in an empty sandbox. Gives the exit code. */
export async function showEnvironment(sandbox: string | undefined): Promise<number> {
  const home = findHome();
  const isGood = await proveEnvironment({
    home,
    onCheck: (command) => {
      tell(`Checks the project: ${command}`);
    },
    onNews: (news) => {
      // The output is on the screen already.
      tell(describeEnvironment({ ...news, reason: '', type: 'environment' }).trimEnd());
    },
    onOutput: (chunk) => {
      process.stdout.write(chunk);
    },
    repo: await realpath(process.cwd()),
    sandbox: chooseSandbox(sandbox) ?? 'local',
    sandboxes: listSandboxes(home),
  });
  tell(isGood ? 'The environment works.' : 'The environment does not work yet.');
  return isGood ? 0 : 1;
}

function tell(text: string): void {
  process.stdout.write(`\n${text}\n`);
}
