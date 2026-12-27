import type { Readiness } from './sandbox.ts';

/** What every provider has that lets an agent reach something outside of the project. */
export interface Ability {
  /** The name in the config. */
  readonly name: string;
  /** The name for people. */
  readonly title: string;
  /** One line that says what the developer gets, and what it can see. */
  readonly about: string;
  readonly check: () => Promise<Readiness>;
  /** Missing when it needs no account. */
  readonly account?: {
    /** Keeps the key on this computer when the provider accepts it. */
    readonly connect: (key: string) => Promise<void>;
    readonly disconnect: () => Promise<void>;
  };
  /** Missing when Udon cannot install it on this system. */
  readonly install?: {
    /** What runs, for the developer to read before their yes. */
    readonly command: string;
    readonly run: () => Promise<void>;
  };
}

/** What a tool gives back to an agent. */
export interface AbilityAnswer {
  readonly text: string;
  readonly images: readonly AbilityImage[];
}

export interface AbilityImage {
  /** In Base64. */
  readonly data: string;
  readonly mimeType: string;
}
