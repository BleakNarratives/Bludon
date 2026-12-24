import path from 'node:path';

import { SETUP_MESSAGE } from '@udon/session';

import { nameSandbox, NO_SANDBOX } from './home.ts';
import { runSession } from './run.ts';

export interface SetUpOptions {
  readonly model?: string | undefined;
  readonly sandbox?: string | undefined;
}

/** Lets the agent write the recipe of this project. Gives the exit code. */
export async function setUp({ model, sandbox }: SetUpOptions): Promise<number> {
  const name = nameSandbox(sandbox) ?? 'local';
  if (name === 'local:folder' || name === NO_SANDBOX) {
    throw new Error('This place has no wall, so a recipe cannot run there. Use a container.');
  }
  const exitCode = await runSession({ json: false, message: SETUP_MESSAGE, model, sandbox: name });
  if (
    exitCode === 0 &&
    (await Bun.file(path.join(process.cwd(), '.udon/environment.yaml')).exists())
  ) {
    process.stdout.write(
      '\nRead .udon/environment.yaml. Udon asks before it runs for the first time. To allow it now: udon environment\n',
    );
  }
  return exitCode;
}
