import type { Outcome, UdonEvent } from "@udon/events";

/** A session of the engine. */
export interface Conversation {
  readonly id: string;
  /** What was said before the session was opened again. */
  readonly history: readonly UdonEvent[];
  readonly send: (message: string) => Promise<Outcome>;
  /** A `quick_answer` event can follow. Gives false when the turn is already over. */
  readonly steer: (message: string) => boolean;
  /** Takes back the messages that the agent has not read. */
  readonly takeUnread: () => readonly string[];
  /** The most logical next message of the developer. Gives nothing when there is no clear one. */
  readonly suggest: () => Promise<string | undefined>;
  readonly abort: () => Promise<void>;
  readonly close: () => Promise<void>;
}

export interface OpenOptions {
  readonly model: string | undefined;
  /** An earlier session. A new one starts when it is missing. */
  readonly session: string | undefined;
}

export interface EarlierSession {
  readonly id: string;
  readonly title: string;
  readonly usedAt: Date;
}

export interface ModelChoice {
  readonly id: string;
  readonly name: string;
  readonly source: string;
}

export type SignInWay = "api_key" | "oauth";

export interface ModelSource {
  readonly id: string;
  readonly name: string;
  readonly isConnected: boolean;
  readonly ways: readonly SignInWay[];
}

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

export interface Endpoint {
  readonly id: string;
  readonly url: string;
  readonly api: "anthropic" | "openai";
}

/** All that the screen needs from the rest of Udon. The screen knows no engine. */
export interface Backend {
  readonly version: string;
  readonly folder: string;
  readonly open: (
    options: OpenOptions,
    onEvent: (event: UdonEvent) => void,
  ) => Promise<Conversation>;
  readonly readBranch: () => Promise<string | undefined>;
  readonly listSessions: () => Promise<readonly EarlierSession[]>;
  readonly listModels: () => Promise<readonly ModelChoice[]>;
  readonly listSources: () => Promise<readonly ModelSource[]>;
  readonly signIn: (id: string, way: SignInWay, dialog: Dialog) => Promise<void>;
  readonly connect: (endpoint: Endpoint, key: string) => Promise<void>;
  /** The settings of the screen, as the last `saveSettings` left them. */
  readonly settings: unknown;
  readonly saveSettings: (settings: object) => Promise<void>;
  /** The terminal copies too, but not every terminal can. */
  readonly copy: (text: string) => Promise<void>;
}
