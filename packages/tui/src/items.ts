import type { Check, Decision, Fleet, Flow } from '@udon/events';

export interface Call {
  readonly target: string;
  readonly output: string;
}

export interface Message {
  readonly kind: 'message';
  readonly text: string;
  /** The name of who wrote it, when it has no signature of a guest. */
  readonly owner: string;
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

/** What the agent decided in one turn. */
export interface DecisionCard {
  readonly kind: 'decisions';
  readonly decisions: readonly Decision[];
}

/** The check of the project in a clean sandbox. */
export interface CheckCard {
  readonly kind: 'check';
  readonly check: Check;
}

/** What a watching agent told the main agent. */
export interface WatchCard {
  readonly kind: 'watch';
  readonly job: string;
  readonly text: string;
  /** It broke off the step that ran. */
  readonly isStop: boolean;
}

/** Where a flow stands. */
export interface FlowCard {
  readonly kind: 'flow';
  readonly flow: Flow;
  /** The developer can still answer it. */
  readonly isCurrent: boolean;
}

/** Many agents at work on one request. */
export interface FleetCard {
  readonly kind: 'fleet';
  readonly fleet: Fleet;
}

export interface LiveCall {
  /** The chat shows the command with its output already. */
  readonly isShown: boolean;
  readonly tool: string;
  readonly target: string;
}

/** Another agent starts with the next job of a flow. */
export interface JobLine {
  readonly kind: 'job';
  readonly at: number;
  readonly count: number;
  readonly name: string;
  /** More than 1 when a check sent the work back. */
  readonly round: number;
}

export type Item =
  | Action
  | Answer
  | CheckCard
  | DecisionCard
  | FleetCard
  | FlowCard
  | JobLine
  | Message
  | Note
  | WatchCard;

/** A message that the agent has not read yet. */
export function waits(item: Item): boolean {
  return item.kind === 'message' && item.isWaiting;
}

/** The command tool ends its output with the first one when the turn was stopped. Pi writes the second one for a call that did not start. */
const STOPPED = /(?:\[aborted\]|^Operation aborted)\s*$/u;

export function readFailure(output: string): Action['state'] {
  return STOPPED.test(output) ? 'stopped' : 'failed';
}
