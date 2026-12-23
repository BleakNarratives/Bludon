import type { Sandbox } from '@udon/provider-api';

import { gitVariables } from './git.ts';

const TIME_LIMIT_SECONDS = 600;
/** In the `.git` of the sandbox, so that no tool takes it for a file of the project. */
export const REPOSITORY = '.git/udon';
const ERRORS = `${REPOSITORY}/errors`;

/** Gives what the script prints. The errors go to a file, because a sandbox mixes both outputs. */
export async function runScript(
  sandbox: Sandbox,
  script: string,
  env: Readonly<Record<string, string>>,
): Promise<string> {
  const chunks: Buffer[] = [];
  const exitCode = await sandbox.run({
    command: `mkdir -p ${REPOSITORY}\n(${script}\n) 2> ${ERRORS}`,
    cwd: sandbox.folder,
    env: { ...gitVariables(REPOSITORY, '.'), ...env },
    onOutput: (chunk) => {
      chunks.push(chunk);
    },
    onReady: () => {
      // These scripts are short and safe to repeat, so nobody has to find them again.
    },
    timeoutSeconds: TIME_LIMIT_SECONDS,
  });
  if (exitCode !== 0) {
    const reason = Buffer.from((await sandbox.readFile(ERRORS)) ?? []).toString();
    throw new Error(`The sandbox could not sync its files: ${reason.trim() || `exit ${exitCode}`}`);
  }
  return Buffer.concat(chunks).toString();
}
