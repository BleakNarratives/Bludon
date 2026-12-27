import type { Backend, KnownPlace } from './backend.ts';
import type { ServiceBackend } from './service-backend.ts';

/** The models for the three kinds of work, as `<provider>/<model>`. */
export interface Levels {
  readonly hard: string;
  readonly normal: string;
  readonly simple: string;
}

/** One answer to a question of the toppings. */
export interface Choice extends Pick<KnownPlace, 'help' | 'id' | 'name' | 'state'> {
  /** What the developer gets with it. */
  readonly about: string;
  /** What Udon runs to install it, after a yes. Missing when Udon cannot do that. */
  readonly command?: string | undefined;
}

/** A question that has a usual answer, so nobody has to look at it. */
export interface Topping {
  readonly id: string;
  /** Questions of the same kind stand together. */
  readonly group: string;
  readonly name: string;
  readonly choices: readonly Choice[];
  /** It opens the list of all services, and has no answer of its own. */
  readonly isServices?: boolean;
  /** Only on or off, so enter changes it without a list. */
  readonly isSwitch?: boolean;
  /** The id of the answer that counts when the developer changes nothing. */
  readonly chosen: string;
}

export interface WizardChoices {
  /** Missing when no model is connected yet. */
  readonly levels: Levels | undefined;
  /** The id of the answer to who starts a fleet. */
  readonly fleet: string;
  /** Null when Udon decides where a session works. */
  readonly place: string | null;
  /** The name of the theme. Missing when it stays as it is. */
  readonly theme?: string;
  /** The id of the answer to each topping. What is missing stays as it is. */
  readonly toppings: Readonly<Record<string, string>>;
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
  | keyof ServiceBackend
  | 'connect'
  | 'connectPlace'
  | 'listModels'
  | 'listPlaces'
  | 'listSources'
  | 'signIn'
> {
  /** What Udon found in the project. */
  readonly facts: readonly Fact[];
  /** Without it, the project has its config, and only the personal part is missing. */
  readonly asksAboutProject: boolean;
  /** As the last session left them. */
  readonly settings: unknown;
  /** Who starts a fleet for large work. */
  readonly fleet: Pick<Topping, 'choices' | 'chosen'>;
  /** Where the project works now. */
  readonly place: string | null;
  /** The best guess, with this model for the hard work. Nothing when no model is connected. */
  readonly suggestLevels: (hard?: string) => Promise<Levels | undefined>;
  /** Some questions count only in some places. */
  readonly listToppings: (place: string | null) => Promise<readonly Topping[]>;
  /** Installs what an answer needs. */
  readonly installChoice: (topping: string, choice: string) => Promise<void>;
  /** Keeps the key of an account when it works. */
  readonly connectChoice: (topping: string, choice: string, key: string) => Promise<void>;
  readonly preview: (choices: WizardChoices) => Promise<readonly FilePreview[]>;
  readonly save: (choices: WizardChoices) => Promise<void>;
}
