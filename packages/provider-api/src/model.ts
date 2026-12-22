import type { ExtensionFactory } from '@earendil-works/pi-coding-agent';

/** What Pi must load before the models of a provider exist. */
export interface ModelExtensions {
  readonly factories: readonly ExtensionFactory[];
  /** Folders of extensions on the disk. A compiled Udon can load these too. */
  readonly paths: readonly string[];
}

export interface ModelProvider {
  /** The name in the config and in `--model <name>/<model>`. */
  readonly name: string;
  /** The name for a person. */
  readonly title: string;
  /** The name that Pi gives to the same provider. */
  readonly piName: string;
  readonly load: (home: string) => Promise<ModelExtensions>;
}
