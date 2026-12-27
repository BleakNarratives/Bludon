import path from 'node:path';

import { readRecipe, RECIPE_FILE } from '@udon/environment';
import type { SharedFiles, Trust } from '@udon/workspace';

import { runClean, TIME_LIMIT_SECONDS } from './clean-run.ts';
import type { CleanPlace } from './clean-run.ts';
import { openOutputFile } from './output.ts';

/** Which files a check looked at. */
export interface FileVersion {
  readonly id: string;
  readonly files: number;
}

export interface CheckResult {
  /** Null when the command did not end, or did not start. */
  readonly exitCode: number | null;
  readonly output: string;
  /** What failed before the command could start. Empty for the command itself. */
  readonly step: string;
}

export interface CheckWatcher {
  readonly signal: AbortSignal;
  readonly onStep: (step: string) => void;
}

/** Runs the check of the project where nothing of the session is, except for its files. */
export interface CleanCheck {
  /** The name of the sandbox provider. */
  readonly place: string;
  /** Its sandboxes cost money, so only the developer starts a check there. */
  readonly isRemote: boolean;
  /** Gives the command. Rejects with the reason when there is none. */
  readonly findCommand: () => Promise<string>;
  readonly readVersion: () => Promise<FileVersion>;
  readonly run: (watcher: CheckWatcher) => Promise<CheckResult>;
}

export interface CleanCheckOptions extends CleanPlace {
  readonly files: Pick<SharedFiles, 'list' | 'sync'>;
  readonly record: Pick<Trust, 'isTrusted'>;
}

export function createCleanCheck(options: CleanCheckOptions): CleanCheck {
  const { files, folder, project, provider, record } = options;
  return {
    findCommand: async () => {
      const command = await readCommand(folder);
      if (!record.isTrusted(project)) {
        throw new Error('You did not allow the recipe of this project, so its check cannot run.');
      }
      return command;
    },
    isRemote: provider.isRemote === true,
    place: provider.name,
    readVersion: async () => {
      await files.sync();
      const list = await files.list();
      const text = JSON.stringify([...list].toSorted(([one], [other]) => (one < other ? -1 : 1)));
      return { files: list.size, id: new Bun.CryptoHasher('sha256').update(text).digest('hex') };
    },
    run: async (watcher) => {
      const output = await openOutputFile();
      let result: Omit<CheckResult, 'output'> = { exitCode: null, step: '' };
      const noted: CheckWatcher = {
        onStep: (step) => {
          result = { exitCode: null, step };
          watcher.onStep(step);
        },
        signal: watcher.signal,
      };
      try {
        const start = { ...noted, findCommand: readCommand, onOutput: output.add };
        const ended =
          (await runClean(options, { ...start, isSaved: true })) ??
          (await runClean(options, { ...start, isSaved: false }));
        result = ended ?? result;
      } catch (error) {
        watcher.signal.throwIfAborted();
        output.add(Buffer.from(`\n${describe(error)}\n`));
      }
      return { ...result, output: await output.finish() };
    },
  };
}

async function readCommand(folder: string): Promise<string> {
  const file = Bun.file(path.join(folder, RECIPE_FILE));
  const command = (await file.exists()) ? readRecipe(await file.text()).check : undefined;
  if (command === undefined) {
    throw new Error(
      `${RECIPE_FILE} has no "check", so Udon does not know how to test this project. To get one: udon setup`,
    );
  }
  return command;
}

/** Says what stopped a check before its command could end. */
export function describe(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.startsWith('timeout:') ? `It did not end in ${TIME_LIMIT_SECONDS} seconds.` : text;
}
