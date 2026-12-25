import type { ModelProvider } from '@udon/provider-api';

/** One model through one account. */
export interface Way {
  /** `<provider>/<model>`. */
  readonly model: string;
  readonly provider: string;
  /** Missing when the developer named no accounts for the provider. */
  readonly account: string | undefined;
}

/** Says if the work of the project may go to a provider. */
export type Rule = (provider: string) => boolean;

interface WaysParts {
  readonly home: string;
  readonly mayUse: Rule;
  /** What the developer should know about these ways. */
  readonly notice: string;
  readonly providers: readonly ModelProvider[];
}

type SomeWays = readonly [Way, ...(readonly Way[])];

/**
 * The accounts that cannot answer now, and until when. All agents of this process share an
 * account, so they share this too.
 */
const blocked = new Map<string, number>();

/** The ways to a model, in the order of the developer. The first one that is free does the work. */
export class Ways {
  public readonly mayUse: Rule;
  public readonly notice: string;
  readonly #home: string;
  readonly #providers: readonly ModelProvider[];
  #all: SomeWays;

  public constructor(all: SomeWays, { home, mayUse, notice, providers }: WaysParts) {
    this.mayUse = mayUse;
    this.notice = notice;
    this.#all = all;
    this.#home = home;
    this.#providers = providers;
  }

  public get all(): SomeWays {
    return this.#all;
  }

  /** The first way that is free. When none is, the one that is free first. */
  public get current(): Way {
    const [first] = this.#all.toSorted((one, other) => findEnd(one) - findEnd(other));
    return this.#all.find((way) => isFree(way)) ?? first ?? this.#all[0];
  }

  /** When none is free: the time at which the first one is. */
  public get freeAt(): number | undefined {
    const end = findEnd(this.current);
    return end <= Date.now() ? undefined : end;
  }

  /** Forgets the models that Udon cannot use. */
  public keep(models: ReadonlySet<string>): void {
    const [first, ...others] = this.#all.filter(({ model }) => models.has(model));
    if (first !== undefined) {
      this.#all = [first, ...others];
    }
  }

  /** Lets the program of the provider use the account of the current way. */
  public use(): Way {
    const { current } = this;
    const { account, provider } = current;
    if (account !== undefined) {
      this.findPlugin(provider)?.accounts?.use(this.#home, account);
    }
    return current;
  }

  /** Missing when Pi has the provider itself, or the developer added its address. */
  public findPlugin(provider: string): ModelProvider | undefined {
    return this.#providers.find(({ name }) => name === provider);
  }
}

/** `isAccount` blocks all models of the account, and else only this one. */
export function blockWay(way: Way, until: number, isAccount: boolean): void {
  blocked.set(isAccount ? nameAccount(way) : nameWay(way), until);
}

/** What a person calls this way. */
export function describeWay({ account, model }: Way): string {
  return account === undefined ? model : `${model} with the account "${account}"`;
}

/** `claude-opus-5-6` for `claude-subscription/claude-opus-5-6`. */
export function readModelId({ model, provider }: Way): string {
  return model.slice(provider.length + 1);
}

function findEnd(way: Way): number {
  return Math.max(blocked.get(nameAccount(way)) ?? 0, blocked.get(nameWay(way)) ?? 0);
}

function isFree(way: Way): boolean {
  return findEnd(way) <= Date.now();
}

function nameAccount({ account = '', provider }: Way): string {
  return `${provider}\n${account}`;
}

function nameWay(way: Way): string {
  return `${nameAccount(way)}\n${way.model}`;
}
