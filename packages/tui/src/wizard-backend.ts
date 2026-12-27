import type { Backend } from './backend.ts';

/** The models for the three kinds of work, as `<provider>/<model>`. */
export interface Levels {
  readonly hard: string;
  readonly normal: string;
  readonly simple: string;
}

export interface WizardChoices {
  /** Missing when no model is connected yet. */
  readonly levels: Levels | undefined;
  /** Null when Udon decides where a session works. */
  readonly place: string | null;
}

/** What a file gets. */
export interface FilePreview {
  readonly name: string;
  readonly note: string;
  readonly lines: readonly string[];
}

export interface Fact {
  readonly name: string;
  readonly text: string;
}

/** All that the first start needs from the rest of Udon. */
export interface WizardBackend extends Pick<
  Backend,
  'connect' | 'connectPlace' | 'listModels' | 'listPlaces' | 'listSources' | 'signIn'
> {
  /** What Udon found in the project. */
  readonly facts: readonly Fact[];
  /** Without it, the project has its config, and only the personal part is missing. */
  readonly asksAboutProject: boolean;
  /** As the last session left them. */
  readonly settings: unknown;
  /** Where the project works now. */
  readonly place: string | null;
  /** The best guess, with this model for the hard work. Nothing when no model is connected. */
  readonly suggestLevels: (hard?: string) => Promise<Levels | undefined>;
  readonly preview: (choices: WizardChoices) => Promise<readonly FilePreview[]>;
  readonly save: (choices: WizardChoices) => Promise<void>;
}
