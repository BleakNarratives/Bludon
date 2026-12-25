import type { ExtensionFactory } from '@earendil-works/pi-coding-agent';

/** What Pi must load before the models of a provider exist. */
export interface ModelExtensions {
  readonly factories: readonly ExtensionFactory[];
  /** Folders of extensions on the disk. A compiled Udon can load these too. */
  readonly paths: readonly string[];
}

/** Several accounts of the developer at one provider. */
export interface ModelAccounts {
  /** The name of the provider under `accounts` in the config. */
  readonly key: string;
  /** From now on, this process works with the account. */
  readonly use: (home: string, name: string) => void;
  /** Lets the developer sign in. The login stays with the program of the provider. */
  readonly signIn: (home: string, name: string) => Promise<void>;
}

export interface ModelProvider {
  /** The name in the config and in `--model <name>/<model>`. */
  readonly name: string;
  /** The name for a person. */
  readonly title: string;
  /** The name that Pi gives to the same provider. */
  readonly piName: string;
  /** Missing when the provider works with one account only. */
  readonly accounts?: ModelAccounts;
  readonly load: (home: string) => Promise<ModelExtensions>;
}
