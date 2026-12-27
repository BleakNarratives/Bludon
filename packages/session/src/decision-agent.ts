import { SessionManager } from '@earendil-works/pi-coding-agent';
import type { AgentSession } from '@earendil-works/pi-coding-agent';
import { clean } from '@udon/events';
import type { Decision } from '@udon/events';

import { createTools } from './commands.ts';
import type { ToolOptions } from './commands.ts';
import { openDecisionCopy } from './decision-copy.ts';
import { closePi, openPi } from './pi.ts';
import type { PiOptions } from './pi.ts';
import { describeTarget, toHistory } from './translate.ts';
import { toPlainLine } from './work.ts';

/** The last requests matter most. */
const MAX_REQUEST_CHARS = 20_000;
const HALF = 0.5;

export type AgentOptions = Pick<
  PiOptions,
  'home' | 'model' | 'permission' | 'project' | 'providers' | 'repo' | 'spending'
> &
  ToolOptions;

export interface ChangeRequest {
  readonly decision: Decision;
  /** The way that the developer wants. */
  readonly way: string;
  readonly others: readonly Decision[];
  readonly messages: AgentSession['messages'];
  readonly onStep: (step: string) => void;
  readonly signal: AbortSignal;
}

/** What the agent did to go another way. */
export interface Changed {
  readonly files: readonly string[];
  /** For example `+12 text`. */
  readonly lines: readonly string[];
}

/**
 * Lets an agent of its own change one decision in a copy of the files. The files of the session
 * change only at the end, all at once, so a failure costs nothing.
 */
export async function changeInCopy(
  options: AgentOptions,
  request: ChangeRequest,
): Promise<Changed> {
  const { onStep, signal } = request;
  signal.throwIfAborted();
  onStep('copies the files');
  await using copy = await openDecisionCopy(options.place, signal);
  // The recipe belongs to the project, so nobody tries it from a copy.
  const place = { ...options.place, folder: copy.folder, tryRecipe: undefined };
  await runAgent({ ...options, place }, request);
  signal.throwIfAborted();
  onStep('brings the change');
  const patch = await copy.compare();
  const changed = readPatch(options.place.hide?.(patch) ?? patch);
  if (changed.files.length === 0) {
    throw new Error('The agent changed nothing.');
  }
  signal.throwIfAborted();
  await copy.bring();
  return changed;
}

async function runAgent(options: AgentOptions, request: ChangeRequest): Promise<void> {
  const { folder } = options.place;
  const { pi } = await openPi({
    conversation: SessionManager.inMemory(folder),
    folder,
    home: options.home,
    model: options.model,
    onEvent: () => {
      // The main agent tells the limits.
    },
    permission: options.permission,
    project: options.project,
    providers: options.providers,
    repo: options.repo,
    spending: options.spending,
    tools: createTools(options),
  });
  const stop = (): void => {
    void pi.abort();
  };
  request.signal.addEventListener('abort', stop);
  const unfollow = pi.subscribe((event) => {
    if (event.type === 'tool_execution_start') {
      request.onStep(`${event.toolName} ${describeTarget(event.args)}`);
    }
  });
  try {
    request.signal.throwIfAborted();
    await pi.prompt(writeTask(folder, request), { expandPromptTemplates: false });
    const answer = pi.messages.findLast((message) => message.role === 'assistant');
    if (answer?.stopReason !== 'stop') {
      throw new Error(answer?.errorMessage ?? 'The model stopped before the end.');
    }
  } finally {
    unfollow();
    request.signal.removeEventListener('abort', stop);
    await closePi(pi);
  }
}

/** The requests are there, or the agent removes something that the developer asked for. */
function writeTask(folder: string, { decision, messages, others, way }: ChangeRequest): string {
  const requests = toHistory(messages)
    .filter((event) => event.type === 'user_message')
    .map((event) => event.text)
    .join('\n\n---\n\n')
    .slice(-MAX_REQUEST_CHARS);
  const now = decision.ways[decision.at] ?? '';
  return `Another agent did the work below, and made a decision without the developer. The developer wants another way. Change it.

The decision: ${decision.title}
Why: ${decision.reason}
Now: ${now}
The developer wants: ${way}
Files that it touched: ${decision.files.join(', ') || 'unknown'}

What the developer asked for until now. All of it stays true and must still work after your change:
<requests>
${requests}
</requests>

The other decisions, which stay as they are:
${others.map((one) => `- ${one.title}: ${one.ways[one.at] ?? ''}`).join('\n') || '- none'}

Rules:
- Work only in ${folder}. It is a copy, and Udon brings your change to the project. Make no commit.
- Change only what follows from the new way. Remove what only the old way needed, also in texts and documentation.
- Change a test only when it tests the old way, and then test the new way in its place. Never skip or remove a test for something that the developer asked for.
- Run the tests of the project at the end, when it has some, and repair what your change broke.
- Answer with one or two short sentences.`;
}

/** Reads the output of `git diff --unified=0`. */
function readPatch(patch: string): Changed {
  const files: string[] = [];
  const lines: string[] = [];
  let [old, now] = [0, 0];
  for (const line of patch.split('\n')) {
    const file = /^diff --git (?<names>.+)$/u.exec(line)?.groups?.['names'];
    const hunk = /^@@ -(?<old>\d+)(?:,\d+)? \+(?<now>\d+)/u.exec(line)?.groups;
    if (file !== undefined) {
      // Without prefixes, the line has the same name two times.
      files.push(toPlainLine(file.slice(0, Math.floor(file.length * HALF))));
      [old, now] = [0, 0];
    } else if (hunk !== undefined) {
      [old, now] = [Number(hunk['old']), Number(hunk['now'])];
    } else if (line.startsWith('-') && old + now > 0) {
      lines.push(`-${old} ${clean(line.slice(1))}`);
      old += 1;
    } else if (line.startsWith('+') && old + now > 0) {
      lines.push(`+${now} ${clean(line.slice(1))}`);
      now += 1;
    }
  }
  return { files, lines };
}
