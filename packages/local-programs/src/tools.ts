import { rm } from 'node:fs/promises';
import path from 'node:path';

import { runProgram } from './program.ts';

const INSTALL_MS = 900_000;
/** Then the program of Udon works as Bun, so the developer needs neither Bun nor Node. */
const AS_BUN = { BUN_BE_BUN: '1' };

/** The packages that Udon installed after a yes. They are in its own folder, never in a project. */
export interface Tools {
  readonly folder: string;
  /** Where a file of a package is, or would be. */
  readonly locate: (...parts: readonly string[]) => string;
  /** What `add` runs, for the developer to read before their yes. */
  readonly describe: (spec: string) => string;
  readonly add: (spec: string) => Promise<void>;
  readonly runScript: (command: readonly string[]) => Promise<void>;
  readonly remove: (name: string) => Promise<void>;
}

export function createTools(home: string): Tools {
  const folder = path.join(home, 'tools');
  const add = (spec: string): readonly string[] => ['add', '--cwd', folder, '--exact', spec];
  const locate: Tools['locate'] = (...parts) => path.join(folder, 'node_modules', ...parts);
  return {
    add: async (spec) => {
      const manifest = Bun.file(path.join(folder, 'package.json'));
      if (!(await manifest.exists())) {
        // Bun then installs here, not in a project further up.
        await manifest.write(`${JSON.stringify({ private: true })}\n`);
      }
      await install([await findBun(folder), ...add(spec)], folder, AS_BUN);
    },
    describe: (spec) => `bun ${add(spec).join(' ')}`,
    folder,
    locate,
    remove: async (name) => rm(locate(name), { force: true, recursive: true }),
    runScript: async (command) => install([await findBun(folder), ...command], folder, AS_BUN),
  };
}

/** `bun compile` leaves the command line of Bun out, and then only the Bun of the developer helps. */
async function findBun(folder: string): Promise<string> {
  for (const program of [process.execPath, Bun.which('bun')]) {
    if (program !== null) {
      // A compiled program knows its version too, so only real work shows the difference.
      const { isOk } = await runProgram([program, '--eval', ''], { cwd: folder, env: AS_BUN });
      if (isOk) {
        return program;
      }
    }
  }
  throw new Error('Udon needs Bun to install this. Get it from https://bun.sh, and try again.');
}

export async function install(
  command: readonly string[],
  cwd: string,
  env: Readonly<Record<string, string>> = {},
): Promise<void> {
  const { isOk, output } = await runProgram(command, { cwd, env, timeoutMs: INSTALL_MS });
  if (!isOk) {
    throw new Error(`This did not install:\n${output}`);
  }
}
