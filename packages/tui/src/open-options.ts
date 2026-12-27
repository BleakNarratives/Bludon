import type { CallQuestion, Mode, UdonEvent } from '@udon/events';

import type { RecipeDialog } from './backend.ts';

/** What Udon does until a session is open. */
export type OpenStep = 'checks' | 'copies' | 'starts';

/** What happens to the connection of a session on a server. */
export interface ServerNews {
  /** The connection broke. The work goes on there, and Udon connects again. */
  readonly onLost: () => void;
  /** It is back. The screen forgets what it shows when `startsOver` is true, and shows the events. */
  readonly onBack: (events: readonly UdonEvent[], startsOver: boolean) => void;
  /** The server does not let this screen in again, and says why. */
  readonly onRefused: (reason: string) => void;
}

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
  readonly onRemote: (place: string, signal?: AbortSignal) => Promise<boolean>;
  readonly onServer: ServerNews;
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
