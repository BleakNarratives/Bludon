import type { CallQuestion, Mode } from '@udon/events';

import type { RecipeDialog } from './backend.ts';

/** What Udon does until a session is open. */
export type OpenStep = 'checks' | 'copies' | 'starts';

export interface OpenOptions {
  /** What the agents may do without the developer. */
  readonly mode: Mode;
  readonly model: string | undefined;
  /** An earlier session. A new one starts when it is missing. */
  readonly session: string | undefined;
  /** Asks before a step of an agent. `signal` takes the question back. */
  readonly onCall: (question: CallQuestion, signal: AbortSignal) => Promise<boolean>;
  readonly onRecipe: RecipeDialog;
  /** Asks before the files of the project go to another computer. It gets the name of the place. */
  readonly onRemote: (place: string) => Promise<boolean>;
  readonly onStep: (step: OpenStep) => void;
  /** Where the session works from now on. It stays where it was when this is missing. */
  readonly moveTo?: Move | undefined;
}

export interface Move {
  /** The id of a `KnownPlace`. */
  readonly place: string;
  /** The work that only the old sandbox has can go. */
  readonly dropsWork: boolean;
}
