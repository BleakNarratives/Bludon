import type { CallQuestion, Mode, UdonEvent } from '@udon/events';
import type { OpenSessionOptions, RecipeDialog, UdonSession } from '@udon/session';

/** What a screen says about the session that it wants. The process knows the rest itself. */
export interface WantedSession extends Pick<
  OpenSessionOptions,
  'model' | 'moveTo' | 'resume' | 'sandbox' | 'startsAway'
> {
  /** What the agents may do without the developer. */
  readonly mode: Mode;
}

export type OpenStep = Parameters<NonNullable<OpenSessionOptions['onStep']>>[0];
export type RecipeQuestion = Parameters<RecipeDialog['allow']>[0];

/** What the process asks and tells the screen. Each question has a number, to take it back. */
export interface ScreenLink {
  readonly allowCall: (question: CallQuestion, key: number) => Promise<boolean>;
  readonly allowRecipe: (question: RecipeQuestion, key: number) => Promise<boolean>;
  readonly allowRemote: (place: string) => Promise<boolean>;
  readonly askValue: (name: string, key: number) => Promise<string>;
  readonly onEvents: (events: readonly UdonEvent[]) => void;
  readonly onStep: (step: OpenStep) => void;
  readonly takeBack: (key: number) => void;
}

/** What the agent wants to do next while no screen is there. It waits until the developer answers. No other question ever has this `id`, so a late yes allows nothing else. */
export type AwayQuestion =
  | { readonly call: CallQuestion; readonly id: string; readonly kind: 'call' }
  | { readonly id: string; readonly kind: 'spending'; readonly spending: RecipeQuestion };

export interface WaitingMessage {
  /** What the small model said about it until now. */
  readonly answer: UdonEvent | undefined;
  readonly text: string;
}

export interface OpenedSession {
  readonly history: readonly UdonEvent[];
  readonly id: string;
  /** The agent works already, because the session went on without a screen. */
  readonly isWorking: boolean;
  /** Why Udon stopped the session without the developer. */
  readonly stopReason: string | undefined;
  /** Messages of the developer that the agent has not read. */
  readonly waiting: readonly WaitingMessage[];
}

export interface SessionStatus {
  readonly hasScreen: boolean;
  /** The screen has gone, and for example a sandbox still stops. */
  readonly isClosing: boolean;
  /** Too many other sessions work without a screen now. */
  readonly isWaiting: boolean;
  readonly isWorking: boolean;
  /** The agent waits for this answer. */
  readonly question: AwayQuestion | undefined;
  /** The first message. The conversation gets its file only with the first answer. */
  readonly title: string;
}

/** An error loses its class on the way, so this one has a field of its own. */
export interface WorkLeft {
  readonly workLeft: readonly string[];
}

/** The work ended a moment ago. Another process can open the session when this one has gone. */
export interface Closing {
  readonly isClosing: true;
}

type Delivery = NonNullable<Awaited<ReturnType<UdonSession['prepareDelivery']>>>;

/** The differences stay with the process until somebody asks for them. */
export interface HostedFile extends Omit<Delivery['files'][number], 'readDifference'> {
  readonly readDifference: () => Promise<readonly string[]>;
}

export interface HostedDelivery extends Omit<Delivery, 'files'> {
  readonly files: readonly HostedFile[];
}
