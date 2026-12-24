import type { CommandRunner } from '@udon/provider-api';
import { z } from 'zod';

import { describePrograms, STOP_PROGRAMS } from './programs.ts';
import { readRecipe, RECIPE_FILE } from './recipe.ts';
import type { Recipe } from './recipe.ts';
import { listSteps, TOOL_VARIABLES } from './steps.ts';
import type { FileIds, Step } from './steps.ts';

const TIME_LIMIT_SECONDS = 1800;
const MS_PER_SECOND = 1000;
/** The reason of a failure is usually at the end. */
const LAST_CHARS = 3000;
/** Outside of the project. A new sandbox does not have it, so it runs all steps. */
const STATE = '"$HOME/.local/state/udon/steps"';

const variables = z.record(z.string(), z.string());

export interface StepNews {
  readonly title: string;
  readonly state: 'failed' | 'ready' | 'starts';
  readonly seconds: number;
  /** The end of the output, after a failure. */
  readonly reason: string;
}

export interface LoadedRecipe {
  readonly text: string;
  /** The values that the developer allowed. */
  readonly secrets: Readonly<Record<string, string>>;
  /** What the agent has to know about the secrets. */
  readonly note?: string | undefined;
}

export interface Prepared {
  /** What a command needs: the way to the tools, and the secrets. */
  readonly env: Readonly<Record<string, string>>;
  /** What went wrong, only the first time. The command can still run. */
  readonly problem?: string;
  /** What the agent has to know, only the first time. */
  readonly note?: string;
  /** Something was installed, so a new saved state makes the next start faster. */
  readonly hasInstalled: boolean;
}

export interface EnvironmentOptions {
  readonly runner: CommandRunner;
  /** The project in the sandbox. */
  readonly folder: string;
  readonly listFiles: () => Promise<FileIds>;
  /** Gives nothing when the project has no recipe. */
  readonly loadRecipe: () => Promise<LoadedRecipe | undefined>;
  /** Leaves out the steps that need a secret, because the result goes into a saved state. */
  readonly isForSaving?: boolean;
  readonly onNews: (news: StepNews) => void;
  readonly onOutput?: (chunk: Buffer) => void;
  /** Stops the step that runs. */
  readonly signal: AbortSignal;
}

export interface Environment {
  /**
   * Runs the steps that are new or that changed, and gives what a command needs. It never fails:
   * the agent has to work also when a step does not, because it can repair the recipe.
   */
  readonly prepare: () => Promise<Prepared>;
  /**
   * Ends the programs that the recipe started, so that their files are whole. It works also after
   * the signal. The next `prepare` starts them again.
   */
  readonly stop: () => Promise<void>;
}

class Preparing {
  readonly #options: EnvironmentOptions;
  #done: Map<string, string> | undefined;
  #env: Prepared['env'] = {};
  #toolsKey = '';
  #secrets: LoadedRecipe['secrets'] = {};
  #secretsNote = '';
  #toldNote = '';
  /** The steps that started a program. */
  readonly #started = new Map<string, string>();
  #hasInstalled = false;
  /** The same step fails again until something changes. */
  #failed = '';

  public constructor(options: EnvironmentOptions) {
    this.#options = options;
  }

  public async run(): Promise<Prepared> {
    this.#hasInstalled = false;
    const before = this.#started.size;
    const problem = await this.#runSteps();
    const names = [...this.#started.values()];
    const notes = [
      ...(this.#secretsNote === this.#toldNote ? [] : [this.#secretsNote]),
      ...(names.length > before ? [describePrograms(names)] : []),
    ].filter((note) => note !== '');
    this.#toldNote = this.#secretsNote;
    return {
      env: { ...this.#secrets, ...this.#env },
      hasInstalled: this.#hasInstalled,
      ...(notes.length > 0 && { note: notes.join('\n') }),
      ...(problem !== undefined && problem !== '' && { problem }),
    };
  }

  public async stop(): Promise<void> {
    if (this.#started.size === 0) {
      return;
    }
    await this.#ask(STOP_PROGRAMS, { signal: new AbortController().signal });
    for (const step of this.#started.keys()) {
      this.#done?.delete(step);
    }
    this.#started.clear();
  }

  /** Gives a text when something failed. It is empty when the agent knows it. */
  async #runSteps(): Promise<string | undefined> {
    try {
      const files = await this.#options.listFiles();
      const loaded = await this.#options.loadRecipe();
      this.#secrets = loaded?.secrets ?? {};
      this.#secretsNote = loaded?.note ?? '';
      if (loaded === undefined) {
        return undefined;
      }
      for (const step of this.#listSteps(readRecipe(loaded.text), files)) {
        const problem = await this.#runStep(step);
        if (problem !== undefined) {
          return problem;
        }
      }
      this.#failed = '';
      return undefined;
    } catch (error) {
      const problem = error instanceof Error ? error.message : String(error);
      if (this.#options.signal.aborted || !this.#isNew(problem)) {
        return '';
      }
      this.#options.onNews({ reason: problem, seconds: 0, state: 'failed', title: RECIPE_FILE });
      return problem;
    }
  }

  #listSteps(recipe: Recipe, files: FileIds): readonly Step[] {
    const steps = listSteps(recipe, files, Object.keys(this.#secrets).toSorted());
    const isPartial = this.#options.isForSaving === true && recipe.secrets.length > 0;
    return isPartial ? steps.filter(({ getsSecrets }) => !getsSecrets) : steps;
  }

  /** Tells each failure once. */
  #isNew(failure: string): boolean {
    const isNew = this.#failed !== failure;
    this.#failed = failure;
    return isNew;
  }

  /** Gives a text when the step failed. It is empty when the agent knows it. */
  async #runStep(step: Step): Promise<string | undefined> {
    this.#done ??= await this.#readDone();
    if (this.#done.get(step.name) !== step.key) {
      if (this.#failed === step.key) {
        return '';
      }
      const failure = await this.#install(step);
      if (failure !== undefined) {
        this.#failed = step.key;
        return `The environment of the project is not ready. This step failed: ${step.title}\n${failure}`;
      }
      this.#done.set(step.name, step.key);
      if (step.program === undefined) {
        this.#hasInstalled = true;
      } else {
        this.#started.set(step.name, step.program);
      }
    }
    if (step.name === 'tools' && this.#toolsKey !== step.key) {
      const { output } = await this.#ask(TOOL_VARIABLES);
      this.#env = variables.parse(JSON.parse(output));
      this.#toolsKey = step.key;
    }
    return undefined;
  }

  async #install(step: Step): Promise<string | undefined> {
    const { onNews, onOutput } = this.#options;
    const { title } = step;
    const start = performance.now();
    onNews({ reason: '', seconds: 0, state: 'starts', title });
    const { exitCode, output } = await this.#ask(writeStep(step), {
      onOutput,
      secrets: step.getsSecrets ? this.#secrets : {},
    });
    const seconds = Math.round((performance.now() - start) / MS_PER_SECOND);
    if (exitCode === 0) {
      onNews({ reason: '', seconds, state: 'ready', title });
      return undefined;
    }
    const reason = output.trim().slice(-LAST_CHARS);
    onNews({ reason, seconds, state: 'failed', title });
    return reason;
  }

  async #readDone(): Promise<Map<string, string>> {
    const { output } = await this.#ask(
      `cd ${STATE} 2> /dev/null || exit 0; for name in *.key; do echo "\${name%.key} $(cat "$name")"; done`,
    );
    return new Map(
      output.split('\n').map((line) => {
        const [name = '', key = ''] = line.split(' ');
        return [name, key];
      }),
    );
  }

  async #ask(
    command: string,
    {
      onOutput,
      secrets = {},
      signal = this.#options.signal,
    }: {
      readonly onOutput?: EnvironmentOptions['onOutput'];
      readonly secrets?: LoadedRecipe['secrets'];
      readonly signal?: AbortSignal;
    } = {},
  ): Promise<{ readonly exitCode: number; readonly output: string }> {
    const { folder, runner } = this.#options;
    const chunks: Buffer[] = [];
    const exitCode = await runner.run({
      command,
      cwd: folder,
      env: { ...secrets, ...this.#env },
      onOutput: (chunk) => {
        chunks.push(chunk);
        onOutput?.(chunk);
      },
      onReady: () => {
        // After a crash, the lock makes the next start wait for the step that still runs.
      },
      signal,
      timeoutSeconds: TIME_LIMIT_SECONDS,
    });
    return { exitCode, output: Buffer.concat(chunks).toString() };
  }
}

export function openEnvironment(options: EnvironmentOptions): Environment {
  const preparing = new Preparing(options);
  let last: Promise<unknown> = Promise.resolve();
  const afterLast = async <T>(work: () => Promise<T>): Promise<T> => {
    const before = last;
    const next = (async () => {
      await before;
      return work();
    })();
    last = Promise.allSettled([next]);
    return next;
  };
  return {
    prepare: async () => afterLast(async () => preparing.run()),
    stop: async () => afterLast(async () => preparing.stop()),
  };
}

/**
 * A step that ended well leaves its key. What it starts in the background must not hold the lock.
 * Bash ignores `set -e` in a group before `||`, so the exit code has a line of its own.
 */
function writeStep({ key, name, program, script }: Step): string {
  if (program !== undefined) {
    return `
      mkdir -p ${STATE} && exec 9> ${STATE}/lock && flock 9 || exit 1
      (
${script}
      ) 9>&-
    `;
  }
  return `
    state=${STATE}
    mkdir -p "$state" && exec 9> "$state/lock" && flock 9 || exit 1
    [ "$(cat "$state/${name}.key" 2> /dev/null)" != ${key} ] || exit 0
    rm -f "$state/${name}.key"
    (
${script}
    ) 9>&-
    code=$?
    [ "$code" = 0 ] || exit "$code"
    echo ${key} > "$state/${name}.key"
  `;
}
