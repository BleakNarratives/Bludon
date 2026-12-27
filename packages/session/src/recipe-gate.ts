import { listServerPorts, readRecipe } from '@udon/environment';
import type { LoadedRecipe, StepNews } from '@udon/environment';
import { compareTexts } from '@udon/workspace';
import type { Trust } from '@udon/workspace';

import type { Cares } from './care-text.ts';
import { createHider } from './hide.ts';
import { findValues, keepValue } from './secret-values.ts';
import type { SecretValue } from './secret-values.ts';
import type { UsefulCheck } from './useful-check.ts';

const NOT_ALLOWED =
  'The developer did not allow the recipe of this project, so nothing is installed. They can read it and then run: udon environment';

export interface RecipeQuestion {
  /**
   * `jobs` asks about the agents that the project describes, and not about its recipe. `flow` asks
   * the same when the developer wants them to do the work, and `fleet` when many agents do it.
   * `fleet-rules`, `fleet-check` and `cares` ask before Udon writes the file of the project.
   */
  readonly kind:
    | 'cares'
    | 'fleet-check'
    | 'fleet-rules'
    | 'fleet'
    | 'flow'
    | 'jobs'
    | 'recipe'
    | 'services'
    | 'spending';
  /** Only with `spending`: what the session used, and what a yes does. */
  readonly used?: readonly string[];
  /** Only with `cares`: the whole new list. */
  readonly cares?: Cares;
  /** Only with `cares`: the points of the developer that go away. The changes show those of the team. */
  readonly dropped?: readonly string[];
  /** Only with `fleet-check`. */
  readonly check?: UsefulCheck;
  readonly recipe: string;
  /** What a yes allows. Missing when it is only what `kind` says. */
  readonly holds?: readonly ('fleet' | 'flow' | 'jobs' | 'services')[];
  /** Without a yes, the recipe does not run at all. Otherwise it runs, but without the secrets. */
  readonly isFirst: boolean;
  /**
   * Lines with a sign and a number, for example `+12 text`. They show what is new since the last yes.
   * Missing when Udon does not know what the developer read then.
   */
  readonly changes?: readonly string[];
  /** What the recipe wants. Without a place, the developer has to give the value. */
  readonly secrets: readonly { readonly name: string; readonly place?: string }[];
}

/** How Udon asks the developer about a recipe. `signal` takes a question back. */
export interface RecipeDialog {
  readonly allow: (question: RecipeQuestion, signal: AbortSignal) => Promise<boolean>;
  /** Gives an empty text when the developer has no value. */
  readonly askValue: (name: string, signal: AbortSignal) => Promise<string>;
  /** Says if somebody can answer now. */
  readonly isThere?: () => boolean;
}

export interface GateOptions {
  readonly record: Trust;
  readonly project: string;
  /** Without it, the answer to each question is no. */
  readonly dialog: RecipeDialog | undefined;
  /** Tells the developer why the secrets are missing. */
  readonly onNews: (news: StepNews) => void;
  /** The work waits also for the question about the secrets. */
  readonly waits?: boolean;
}

interface Asked {
  readonly text: string;
  readonly controller: AbortController;
  readonly answer: Promise<boolean>;
  secrets: LoadedRecipe['secrets'];
  isOpen: boolean;
}

/**
 * Stands between the recipe of a project and the sandbox. The developer allows the commands of a
 * recipe once for each project. The secrets go only to the exact text that the developer read,
 * because the agent or a teammate can change the recipe later.
 */
export class RecipeGate {
  /** Knows each value that this gate gave. */
  public readonly hider = createHider();
  readonly #options: GateOptions;
  #first: Promise<boolean> | undefined;
  #asked: Asked | undefined;

  public constructor(options: GateOptions) {
    this.#options = options;
  }

  /**
   * A sandbox from before can have a value in a file, also when the recipe gets no secrets now. So
   * this comes before the agent reads anything.
   */
  public async hideEarlier(): Promise<void> {
    const { project, record } = this.#options;
    this.#hideValues(await findValues(project, record.givenSecrets(project)));
  }

  public readonly load = async (text: string, signal: AbortSignal): Promise<LoadedRecipe> => {
    const { project, record } = this.#options;
    // The developer must see all of what they allow, so a recipe that is not valid ends here.
    const { secrets: names } = readRecipe(text);
    if (!record.isTrusted(project)) {
      // After a no, the same session does not ask again.
      this.#first ??= this.#ask(text, signal).answer;
      if (!(await this.#first)) {
        throw new Error(NOT_ALLOWED);
      }
    }
    if (names.length === 0) {
      this.#asked?.controller.abort();
      return { secrets: {}, text };
    }
    const asked = this.#asked?.text === text ? this.#asked : this.#ask(text, signal);
    if (asked.isOpen && (this.#options.waits === true || (await this.#isAllowedNow(text, names)))) {
      await asked.answer;
    }
    return { note: describe(names, asked), secrets: asked.secrets, text };
  };

  /** No person has to answer then, so the answer comes at once. */
  async #isAllowedNow(text: string, names: readonly string[]): Promise<boolean> {
    const { dialog, project, record } = this.#options;
    if (dialog === undefined) {
      return true;
    }
    const values = await findValues(project, names);
    return record.trustedText(project) === text && values.size === names.length;
  }

  #ask(text: string, signal: AbortSignal): Asked {
    // A question about an older text is of no use any more.
    this.#asked?.controller.abort();
    const controller = new AbortController();
    const either = AbortSignal.any([signal, controller.signal]);
    const { promise, resolve } = Promise.withResolvers<boolean>();
    const asked: Asked = { answer: promise, controller, isOpen: true, secrets: {}, text };
    this.#asked = asked;
    void (async () => {
      let isAllowed = false;
      try {
        const given = await this.#decide(text, either);
        isAllowed = given !== undefined;
        asked.secrets = given ?? {};
      } catch {
        // A question that broke is no yes.
      }
      asked.isOpen = false;
      resolve(isAllowed);
    })();
    return asked;
  }

  /** Gives the values, or nothing after a no. */
  async #decide(text: string, signal: AbortSignal): Promise<LoadedRecipe['secrets'] | undefined> {
    const { dialog, project, record } = this.#options;
    const recipe = readRecipe(text);
    const names = [...new Set(recipe.secrets)];
    const values = new Map(await findValues(project, names));
    const missing = names.filter((name) => !values.has(name));
    const isFirst = !record.isTrusted(project);
    const isKnown = !isFirst && record.trustedText(project) === text;
    if (!isKnown || missing.length > 0) {
      const question = this.#describe(text, { isFirst, names, values });
      if (dialog === undefined || !(await dialog.allow(question, signal)) || signal.aborted) {
        if (!isFirst && !signal.aborted) {
          this.#tellMissing(names, explain(isKnown));
        }
        return undefined;
      }
      record.trust(project, listServerPorts(recipe));
      record.trustText(project, text);
      await this.#askValues(missing, values, signal);
    }
    record.noteSecrets(project, [...values.keys()]);
    return this.#hideValues(values);
  }

  #hideValues(values: ReadonlyMap<string, SecretValue>): LoadedRecipe['secrets'] {
    const secrets = Object.fromEntries([...values].map(([name, { value }]) => [name, value]));
    this.hider.add(secrets);
    return secrets;
  }

  async #askValues(
    missing: readonly string[],
    values: Map<string, SecretValue>,
    signal: AbortSignal,
  ): Promise<void> {
    const { dialog, project } = this.#options;
    for (const name of missing) {
      const value = (await dialog?.askValue(name, signal)) ?? '';
      if (value === '') {
        this.#tellMissing([name], 'You gave no value.');
      } else {
        values.set(name, { place: '', value });
        if (!(await keepValue(project, name, value))) {
          this.#tellMissing(
            [name],
            'Udon could not keep it in the keychain, so it asks again next time.',
          );
        }
      }
    }
  }

  #tellMissing(names: readonly string[], reason: string): void {
    const title = `the secrets ${names.join(', ')}`;
    this.#options.onNews({ reason, seconds: 0, state: 'failed', title });
  }

  #describe(
    recipe: string,
    {
      isFirst,
      names,
      values,
    }: {
      readonly isFirst: boolean;
      readonly names: readonly string[];
      readonly values: ReadonlyMap<string, SecretValue>;
    },
  ): RecipeQuestion {
    const { project, record } = this.#options;
    const before = isFirst ? null : record.trustedText(project);
    return {
      ...(before !== null && { changes: compareTexts(before, recipe) }),
      isFirst,
      kind: 'recipe',
      recipe,
      secrets: names.map((name) => {
        const place = values.get(name)?.place;
        return place === undefined ? { name } : { name, place };
      }),
    };
  }
}

function explain(isKnown: boolean): string {
  return isKnown
    ? 'A value is missing. To give it: udon environment'
    : 'The recipe is not the one that you allowed, so it runs without them. To read the change and allow it: udon environment';
}

/** Tells the agent what its commands get. */
function describe(names: readonly string[], { isOpen, secrets }: Asked): string {
  const given = names.filter((name) => name in secrets);
  const missing = names.filter((name) => !(name in secrets));
  return [
    ...(given.length > 0
      ? [
          `Each command has these secrets as variables: ${given.join(', ')}. In an output, you see the name in place of a long value.`,
        ]
      : []),
    ...(missing.length > 0
      ? [
          `These secrets are missing: ${missing.join(', ')}. ${isOpen ? 'Udon asks the developer now. The recipe runs without them until then.' : 'Only the developer can give them.'}`,
        ]
      : []),
  ].join('\n');
}
