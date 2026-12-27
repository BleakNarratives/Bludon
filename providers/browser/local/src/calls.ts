import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { runProgram } from '@udon/local-programs';
import type { AbilityImage, BrowserProvider } from '@udon/provider-api';

import { writeStep } from './steps.ts';

export const MAX_CHARS = 12_000;

/** Both programs know the same commands, because Ardia took them from agent-browser. */
export interface Program {
  /** The program and its first words. Nothing when it is not installed. */
  readonly find: () => Promise<readonly string[] | undefined>;
  /** Several steps for one call. */
  readonly writeSteps: (steps: readonly (readonly string[])[]) => string;
  readonly mark: readonly string[];
}

export interface Target {
  /** Says which browser the program drives, when it is not its usual one. */
  readonly env?: Readonly<Record<string, string>>;
  /** Never in a message, for example a key. */
  readonly secrets?: readonly string[];
}

/** Does the steps with a program. */
export function createCalls(
  program: Program,
  { env = {}, secrets = [] }: Target = {},
): Pick<BrowserProvider, 'close' | 'run'> {
  const start = async (session: string): Promise<readonly string[]> => {
    const found = await program.find();
    if (found === undefined) {
      throw new Error('This browser is not installed. The developer sets it up with: udon init');
    }
    return [...found, '--session', session];
  };
  return {
    close: async (session) => {
      const { isOk, output } = await runProgram([...(await start(session)), 'close'], {
        cwd: tmpdir(),
        env,
      });
      if (!isOk) {
        throw new Error(`The browser did not close: ${hide(output, secrets)}`);
      }
    },
    run: async (session, steps, signal) => {
      const command = await start(session);
      const folder = await mkdtemp(path.join(tmpdir(), 'udon-browser-'));
      try {
        const pictures: string[] = [];
        const lines = steps.map((step, index) => {
          const picture = path.join(folder, `${index}.png`);
          if (step.do === 'screenshot') {
            pictures.push(picture);
          }
          return writeStep(step, { mark: program.mark, picture });
        });
        const { isOk, output } = await runProgram(
          [...command, '--max-output', String(MAX_CHARS), 'batch', '--bail'],
          { cwd: folder, env, input: program.writeSteps(lines), signal },
        );
        if (!isOk) {
          throw new Error(output === '' ? 'The browser gave no answer.' : hide(output, secrets));
        }
        return {
          images: await Promise.all(pictures.map(async (one) => readPicture(one))),
          text: output,
        };
      } finally {
        await rm(folder, { force: true, recursive: true });
      }
    },
  };
}

function hide(text: string, secrets: readonly string[]): string {
  let hidden = text;
  for (const secret of secrets) {
    hidden = hidden.replaceAll(secret, '[hidden]');
  }
  return hidden;
}

async function readPicture(file: string): Promise<AbilityImage> {
  const bytes = await Bun.file(file).bytes();
  return { data: bytes.toBase64(), mimeType: 'image/png' };
}
