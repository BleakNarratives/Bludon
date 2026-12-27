export interface Choice {
  readonly id: string;
  readonly label: string;
  readonly hint?: string;
}

export interface Question {
  readonly message: string;
  /** A secret does not appear on the screen. A question with choices takes no text. */
  readonly isSecret?: boolean;
  readonly choices?: readonly Choice[];
  readonly placeholder?: string;
  /** Another way gave the answer, for example the browser. */
  readonly signal?: AbortSignal;
}

/** How a sign-in talks to the developer. */
export interface Dialog {
  readonly ask: (question: Question) => Promise<string>;
  readonly tell: (news: string) => void;
}
