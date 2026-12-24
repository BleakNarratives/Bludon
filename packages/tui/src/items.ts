export interface Call {
  readonly target: string;
  readonly output: string;
}

export interface Message {
  readonly kind: 'message';
  readonly text: string;
  /** Udon works and has not read the message yet. */
  readonly isWaiting: boolean;
  /** The developer said it while Udon worked. */
  readonly isAside: boolean;
  /** What Udon said at once, while it worked. */
  readonly quickAnswer?: string;
}

export interface Answer {
  readonly kind: 'answer';
  readonly text: string;
  readonly isComplete: boolean;
}

/** One thing that Udon did. Several files that it reads one after the other are one thing. */
export interface Action {
  readonly kind: 'action';
  readonly tool: string;
  readonly calls: readonly Call[];
  /** `stopped` means that the developer stopped it. */
  readonly state: 'failed' | 'ok' | 'runs' | 'stopped';
}

export interface Note {
  readonly kind: 'note';
  readonly text: string;
  readonly isProblem: boolean;
  /** Missing when Udon only says something. */
  readonly step?: Step;
}

/** One step of the recipe. Its line changes when it ends. */
export interface Step {
  readonly title: string;
  readonly seconds: number;
  /** `stopped` means that the session closed before the end. */
  readonly state: 'failed' | 'ready' | 'starts' | 'stopped';
}

export type Item = Action | Answer | Message | Note;
