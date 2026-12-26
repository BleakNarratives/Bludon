import type { Outcome, UdonEvent } from '@udon/events';

/** How much there is, and how much of it is free. In bytes. */
export interface Space {
  readonly free: number;
  readonly total: number;
}

export interface OpenPort {
  readonly port: number;
  readonly program?: string;
  /** Where it is on this computer. Missing until the developer opens it. */
  readonly localPort?: number;
}

export interface Machine {
  readonly system?: string;
  readonly cpus?: number;
  /** How busy all cores together are, from 0 to 100. */
  readonly cpuPercent?: number;
  readonly memory?: Space;
  readonly disk?: Space;
  readonly ports: readonly OpenPort[];
}

/** Where a session works. It has no sandbox when it works in the folder of the developer. */
export interface Place {
  readonly folder: string;
  readonly sandbox?: {
    readonly name: string;
    /** The folder as the agent knows it. */
    readonly folder: string;
    readonly isOnSharedMachine: boolean;
    readonly machine: Machine;
  };
}

/** What a session in a copy did, and the project does not have yet. */
export interface ChangedFile {
  readonly path: string;
  readonly kind: 'changed' | 'deleted' | 'new';
  /** Gives lines with a sign and a number, for example `+12 text`. */
  readonly readDifference: () => Promise<readonly string[]>;
}

export interface Delivery {
  readonly files: readonly ChangedFile[];
  /** Both sides changed these. The project keeps its own text. */
  readonly apart: readonly string[];
  /** Writes the files into the project. Gives those that it left out. */
  readonly bring: () => Promise<readonly string[]>;
}

/** What happens with a flow that waits. */
export type FlowOrder = { readonly kind: 'end' } | { readonly kind: 'go-on' };

/** A session of the engine. */
export interface Conversation {
  readonly id: string;
  /** What was said before the session was opened again. */
  readonly history: readonly UdonEvent[];
  /** The agent works already, because the session went on without a screen. */
  readonly isWorking: boolean;
  /** Messages from before that the agent has not read. */
  readonly waiting: readonly { readonly answer: UdonEvent | undefined; readonly text: string }[];
  /** Why Udon stopped the session without the developer. */
  readonly stopReason: string | undefined;
  /** Waits for the end of the turn that runs now. */
  readonly waitForTurn: () => Promise<Outcome>;
  readonly send: (message: string) => Promise<Outcome>;
  /** Settles when a job needs the developer, or at the end. The `flow` events say how it goes. */
  readonly runFlow: (order: FlowOrder) => Promise<Outcome>;
  /** Stops one agent of a room. */
  readonly stopPart: (name: string) => Promise<void>;
  /** Tells one agent of a room something. Gives false when it is too late for that. */
  readonly tellPart: (name: string, message: string) => Promise<boolean>;
  /** A `quick_answer` event can follow. Gives false when the turn is already over. */
  readonly steer: (message: string) => Promise<boolean>;
  /** Takes back the messages that the agent has not read. */
  readonly takeUnread: () => Promise<readonly string[]>;
  /** The most logical next message of the developer. Gives nothing when there is no clear one. */
  readonly suggest: () => Promise<string | undefined>;
  /** The developer opened the note of a `side_note` event. */
  readonly readSideNote: () => Promise<void>;
  /** The developer wants these decisions as they are. */
  readonly keepDecisions: (ids: readonly string[]) => Promise<void>;
  /** An agent goes another way. The `decisions` events say how it goes. */
  readonly changeDecision: (id: string, way: string) => Promise<void>;
  readonly stopDecision: () => Promise<void>;
  /** Checks the project in a clean sandbox. The `check` events say how it goes. `look` only finds out if the last one is old. */
  readonly check: (order: 'look' | 'run' | 'stop') => Promise<void>;
  /** Says which text a file gets that waits for the developer. */
  readonly settleFile: (file: string, choice: 'agent' | 'developer') => Promise<void>;
  /** Gives nothing when the session works in the project itself. */
  readonly listChanges: () => Promise<readonly ChangedFile[] | undefined>;
  readonly prepareDelivery: () => Promise<Delivery | undefined>;
  readonly describePlace: () => Promise<Place>;
  /** Opens a server of the sandbox on this computer. Gives nothing when that is not possible. */
  readonly openPort: (port: number) => Promise<number | undefined>;
  /** Closes it on this computer. The server goes on in the sandbox. */
  readonly closePort: (port: number) => Promise<void>;
  readonly abort: () => Promise<void>;
  /** Leaves the servers of the agent alone at `close`, because the session opens again at once. */
  readonly keepServers: () => Promise<void>;
  /** Stops the work. */
  readonly close: () => Promise<void>;
  /** Leaves the session. It goes on while the agent works, and then it closes. Gives true when it goes on. */
  readonly leave: () => Promise<boolean>;
  /** Settles when the engine has gone, also when it broke. */
  readonly ended: Promise<void>;
}

/** What Udon does until a session is open. */
export type OpenStep = 'checks' | 'copies' | 'starts';

export interface OpenOptions {
  readonly model: string | undefined;
  /** An earlier session. A new one starts when it is missing. */
  readonly session: string | undefined;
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

/** A place where a session can work. */
export interface KnownPlace {
  readonly id: string;
  readonly name: string;
  /** Without a wall, the agent has all rights of the developer. */
  readonly hasWall: boolean;
  /** The session works here now, or it starts here. */
  readonly isHere: boolean;
  /** It is another computer, so the files of the project leave this one. */
  readonly isRemote: boolean;
  readonly state: 'missing' | 'off' | 'ready' | 'unconnected';
  /** What the developer does when it is missing or off. */
  readonly help?: string;
}

export interface RecipeQuestion {
  /** `jobs` asks about the agents that watch, and `flow` and `room` about those that do the work.
   * `room-rules` asks before Udon writes the file. */
  readonly kind: 'flow' | 'jobs' | 'recipe' | 'room-rules' | 'room';
  readonly recipe: string;
  /** What a yes allows. Missing when it is only what `kind` says. */
  readonly holds?: readonly ('flow' | 'jobs' | 'room')[];
  /** Without a yes, the recipe does not run at all. Otherwise it only gets no secrets. */
  readonly isFirst: boolean;
  /** What is new since the last yes, as lines like `+12 text`. */
  readonly changes?: readonly string[];
  /** Without a place, the developer has to give the value. */
  readonly secrets: readonly { readonly name: string; readonly place?: string }[];
}

/** How the engine asks about the recipe of the project. `signal` takes a question back. */
export interface RecipeDialog {
  readonly allow: (question: RecipeQuestion, signal: AbortSignal) => Promise<boolean>;
  /** Gives an empty text when the developer has no value. */
  readonly askValue: (name: string, signal: AbortSignal) => Promise<string>;
}

export interface EarlierSession {
  readonly id: string;
  readonly title: string;
  /** All that was said, to search in. */
  readonly text: string;
  readonly usedAt: Date;
  readonly model: string | undefined;
  /** The project, as a person reads it. */
  readonly folder: string;
  /** Null when it has none. */
  readonly sandbox: string | null;
  /** Without a sandbox, it works in a copy of the project. */
  readonly isCopy: boolean;
  /**
   * `works` and `waits` have no screen. `ready` ended without one, and `stopped` did not end. Another Udon shows a
   * session that is `elsewhere`, so no other one can open it.
   */
  readonly state: 'closed' | 'elsewhere' | 'ready' | 'stopped' | 'waits' | 'works';
}

/** An old session with work that is nowhere else. */
export interface OldWork {
  readonly sessionId: string;
  readonly usedAt: Date;
}

export interface ModelChoice {
  readonly id: string;
  readonly name: string;
  readonly source: string;
}

export type SignInWay = 'api_key' | 'oauth';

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
  readonly api: 'anthropic' | 'openai';
}

/** All that the screen needs from the rest of Udon. The screen knows no engine. */
export interface Backend {
  /** Whether the terminal can draw the icons of a Nerd Font. */
  readonly hasIcons: boolean;
  readonly version: string;
  readonly folder: string;
  /** The sandbox of a new session. Missing when it works in the folder itself. */
  readonly sandbox: string | undefined;
  /** Where the agents start that the developer sends off from the list. It stays the same when they open another project. */
  readonly newAgents: { readonly folder: string; readonly sandbox: string | undefined };
  /** Looks which places are ready. It gets the place of the session. */
  readonly listPlaces: (current: string) => Promise<readonly KnownPlace[]>;
  /** Keeps the key of an account when the place accepts it. */
  readonly connectPlace: (id: string, key: string) => Promise<void>;
  /** Where the developer wants new sessions of this project. Null when Udon decides. */
  readonly readUsualPlace: () => Promise<string | null>;
  readonly saveUsualPlace: (place: string | null) => Promise<void>;
  /** Rejects with a `WorkLeftError` when a move would lose work. */
  readonly open: (
    options: OpenOptions,
    onEvent: (event: UdonEvent) => void,
  ) => Promise<Conversation>;
  /** Starts a new session that works in the background. Its questions get no answer. */
  readonly startAway: (task: string, model: string) => Promise<void>;
  readonly readBranch: () => Promise<string | undefined>;
  readonly listSessions: () => Promise<readonly EarlierSession[]>;
  /** What works in the background now, in all projects, and what the developer has not seen yet. */
  readonly listAway: () => Promise<readonly EarlierSession[]>;
  /** What was said in a session, without opening it. */
  readonly readHistory: (id: string) => Promise<readonly UdonEvent[]>;
  /** Deletes old sandboxes and copies without work. Gives the sessions that hold some. */
  readonly cleanUp: () => Promise<readonly OldWork[]>;
  /** Deletes the sandbox and the copy of a session, with the work in them. */
  readonly deleteWork: (sessionId: string) => Promise<void>;
  /** Stops a session, and deletes its sandbox, its copy and its conversation. It stays when its sandbox does. */
  readonly deleteSession: (sessionId: string) => Promise<void>;
  readonly listModels: () => Promise<readonly ModelChoice[]>;
  readonly listSources: () => Promise<readonly ModelSource[]>;
  readonly signIn: (id: string, way: SignInWay, dialog: Dialog) => Promise<void>;
  readonly connect: (endpoint: Endpoint, key: string) => Promise<void>;
  /** The settings of the screen, as the last `saveSettings` left them. */
  readonly settings: unknown;
  readonly saveSettings: (settings: object) => Promise<void>;
  readonly openUrl: (url: string) => Promise<void>;
  /** Asks the server. A database, for example, has no page for a browser. */
  readonly isWebPage: (url: string) => Promise<boolean>;
  /** The terminal copies too, but not every terminal can. */
  readonly copy: (text: string) => Promise<void>;
}

export interface ScreenOptions {
  readonly backend: Backend;
  /** `<provider>/<model>` */
  readonly model: string;
  /** What the developer must know before the first message. */
  readonly problem?: string | undefined;
  /** The session to open first, or `true` for the list of them, or the list of the agents. It keeps its own model without one. */
  readonly earlier?:
    'agents' | true | { readonly id: string; readonly model: string | undefined } | undefined;
}
