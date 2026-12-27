import { OWN_COMMAND } from '@udon/events';

import type { OpenStep } from './backend.ts';
import type { Opening } from './connection.ts';
import { toLine } from './text.ts';
import type { Action, Call, Item, LiveCall } from './transcript.ts';

interface Verbs {
  readonly done: string;
  readonly live: string;
}

const VERBS = new Map<string, Verbs>([
  [OWN_COMMAND, { done: 'you ran', live: 'runs' }],
  ['bash', { done: 'ran', live: 'runs' }],
  ['browser', { done: 'used the browser', live: 'uses the browser' }],
  ['computer', { done: 'used your computer', live: 'uses your computer' }],
  ['computer_look', { done: 'looked at your computer', live: 'looks at your computer' }],
  ['edit', { done: 'changed', live: 'changes' }],
  ['recall', { done: 'looked up a memory', live: 'looks up a memory' }],
  ['remember', { done: 'noted for later', live: 'notes for later' }],
  ['read', { done: 'read', live: 'reads' }],
  ['search_company', { done: 'searched the company memory', live: 'searches the company memory' }],
  ['start_fleet', { done: 'asked for a fleet', live: 'asks for a fleet' }],
  ['tool_search', { done: 'used your services', live: 'uses your services' }],
  ['web', { done: 'searched the web', live: 'searches the web' }],
  ['write', { done: 'wrote', live: 'writes' }],
]);

const NAMED_FILES = 3;

export function isOwnCommand(item: Item): boolean {
  return item.kind === 'action' && item.tool === OWN_COMMAND;
}

export function isCommand(tool: string): boolean {
  return tool === 'bash' || tool === OWN_COMMAND;
}

export interface ActionLine {
  readonly verb: string;
  readonly target: string;
  readonly more: string;
}

/** Says in one line what Udon did. */
export function describeAction({ calls, state, tool }: Action): ActionLine {
  const isLive = state === 'runs' && tool === OWN_COMMAND;
  const verb = isLive ? nameLive(tool) : (VERBS.get(tool)?.done ?? tool);
  const [first, ...others] = calls;
  if (first === undefined) {
    return { more: '', target: '', verb };
  }
  if (others.length > 0) {
    const names = calls.slice(0, NAMED_FILES).map(({ target }) => getName(target));
    const rest = calls.length - names.length;
    const more = [...names, ...(rest > 0 ? [`${rest} more`] : [])].join(', ');
    return { more, target: `${calls.length} files`, verb };
  }
  return { more: summarize(tool, state, first), target: toLine(first.target), verb };
}

const STEPS = {
  checks: 'looks for work in the old sandbox',
  copies: 'copies your files',
  starts: 'starts the sandbox',
} as const satisfies Record<OpenStep, string>;

/** Says what the developer waits for until the session is open. */
export function describeOpening({ movesTo, step }: Opening): string | undefined {
  const text = step === undefined ? undefined : STEPS[step];
  if (movesTo === undefined) {
    return text;
  }
  return `moves to ${movesTo}${text === undefined ? '' : `: ${text}`}`;
}

export function describeLive(call: LiveCall | undefined): string {
  if (call === undefined) {
    return 'thinks';
  }
  return call.isShown ? nameLive(call.tool) : `${nameLive(call.tool)} ${toLine(call.target)}`;
}

/** The word for a call that runs now. */
export function nameLive(tool: string): string {
  return VERBS.get(tool)?.live ?? tool;
}

function summarize(tool: string, state: Action['state'], { output }: Call): string {
  if (state === 'stopped') {
    return 'stopped';
  }
  if (isCommand(tool) && state === 'failed') {
    return /\[(?<reason>exit code \d+)\]\s*$/u.exec(output)?.groups?.['reason'] ?? 'failed';
  }
  if (state === 'failed') {
    return 'failed';
  }
  const { added, removed } = countChanges(output);
  return tool === 'edit' || (tool === 'write' && added + removed > 0)
    ? `+${added} -${removed}`
    : '';
}

export interface Changes {
  readonly added: number;
  readonly removed: number;
}

export function countChanges(diff: string): Changes {
  const kinds = diff.split('\n').map((line) => kindOf(line));
  return {
    added: kinds.filter((kind) => kind === 'added').length,
    removed: kinds.filter((kind) => kind === 'removed').length,
  };
}

/** The diff of Pi has the sign and the number of the line at the start. */
export function kindOf(line: string): 'added' | 'other' | 'removed' {
  if (/^\+\s*\d+ /u.test(line)) {
    return 'added';
  }
  return /^-\s*\d+ /u.test(line) ? 'removed' : 'other';
}

/** The lines of the diff, without the sentence that the agent reads. */
export function readDiff(output: string): string {
  return output.replace(/^(?:Edited|Wrote) .*\n/u, '');
}

export function getName(path: string): string {
  return path.split('/').at(-1) ?? path;
}
