/** One thing that matters to the developer. */
export interface Care {
  readonly lookFor: string;
  /** Missing when a small one looks for it. */
  readonly model?: string | undefined;
  readonly name: string;
}

export interface RecipeQuestion {
  /** `jobs` asks about the agents that watch, and `flow` and `fleet` about those that do the work.
   * `fleet-rules`, `fleet-check` and `cares` ask before Udon writes the file. */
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
  /** What the session used, and what a yes does. Only with `spending`. */
  readonly used?: readonly string[];
  /** What the agents that watch look for. Only with `cares`. */
  readonly cares?: { readonly personal: readonly Care[]; readonly team: readonly Care[] };
  /** The points of the developer that go away. Only with `cares`. */
  readonly dropped?: readonly string[];
  /** A check that helped in the last fleet. Only with `fleet-check`. */
  readonly check?: {
    /** What the lead gave to a writer. */
    readonly found: readonly string[];
    readonly lookFor: string;
    readonly name: string;
  };
  readonly recipe: string;
  /** What a yes allows. Missing when it is only what `kind` says. */
  readonly holds?: readonly ('fleet' | 'flow' | 'jobs' | 'services')[];
  /** Without a yes, the recipe does not run at all. Otherwise it only gets no secrets. */
  readonly isFirst: boolean;
  /** What is new since the last yes, as lines like `+12 text`. */
  readonly changes?: readonly string[];
  /** Without a place, the developer has to give the value. */
  readonly secrets: readonly { readonly name: string; readonly place?: string }[];
}

/** How the engine asks about the recipe of the project. `signal` takes a question back. */
export interface RecipeDialog {
  readonly allow: (question: RecipeQuestion, signal: AbortSignal) => Promise<boolean>;
  /** Gives an empty text when the developer has no value. */
  readonly askValue: (name: string, signal: AbortSignal) => Promise<string>;
}
