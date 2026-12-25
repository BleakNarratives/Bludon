import { styleText } from 'node:util';

import {
  clean,
  describeEnvironment,
  describeLeftover,
  describeVerdict,
  describeWaiting,
  describeWatchers,
} from '@udon/events';
import type { UdonEvent } from '@udon/events';

const MAX_TARGET = 100;

/** Prints events as plain lines, for a person. */
export function createPlainScreen(print: (text: string) => void): (event: UdonEvent) => void {
  const calls = new Map<string, string>();
  return (event) => {
    if (event.type === 'tool_started') {
      calls.set(event.callId, `${event.tool} ${shorten(event.target)}`);
    }
    const line = describe(event, calls);
    if (line !== undefined) {
      print(line);
    }
    if (event.type === 'tool_ended') {
      calls.delete(event.callId);
    }
  };
}

/** Gives the text for one event, or nothing when the person need not see it. */
function describe(event: UdonEvent, calls: ReadonlyMap<string, string>): string | undefined {
  switch (event.type) {
    case 'session_opened': {
      const verb = event.resumed ? 'Resumed' : 'Started';
      const start = `${verb} session ${event.sessionId} with ${event.model}`;
      return dim(start) + describePlace(event);
    }
    case 'environment':
    case 'files_waiting':
    case 'leftover_command':
    case 'model_used':
    case 'retrying':
    case 'sync_failed':
    case 'verdict':
    case 'watch_note':
    case 'watchers': {
      return describeNews(event);
    }
    case 'text': {
      return clean(event.delta);
    }
    case 'text_ended': {
      return '\n';
    }
    case 'tool_started': {
      return dim(`> ${calls.get(event.callId) ?? event.tool}`);
    }
    case 'tool_ended': {
      return event.ok ? undefined : red(`x ${calls.get(event.callId) ?? 'tool'}`);
    }
    case 'turn_ended': {
      return describeEnd(event);
    }
    default: {
      // The others are for a screen that stays open.
      return undefined;
    }
  }
}

function describePlace({ folder, isCopy }: UdonEvent & { type: 'session_opened' }): string {
  return isCopy ? dim(`This session works in a copy of the project: ${folder}`) : '';
}

function describeNews(
  event: UdonEvent & {
    type:
      | 'environment'
      | 'files_waiting'
      | 'leftover_command'
      | 'model_used'
      | 'retrying'
      | 'sync_failed'
      | 'verdict'
      | 'watch_note'
      | 'watchers';
  },
): string | undefined {
  if (event.type === 'leftover_command') {
    return dim(`${describeLeftover(event.state)}: ${shorten(event.command)}`);
  }
  if (event.type === 'model_used') {
    return event.reason === '' ? undefined : dim(event.reason);
  }
  if (event.type === 'retrying') {
    return dim(`Trying again (${event.attempt}): ${event.reason}`);
  }
  if (event.type === 'environment') {
    const text = describeEnvironment(event);
    return event.state === 'failed' ? red(text) : dim(text);
  }
  if (event.type === 'watch_note') {
    return describeWatchNote(event);
  }
  if (event.type === 'watchers') {
    return dim(describeWatchers(event));
  }
  if (event.type === 'verdict') {
    const line = describeVerdict(event.problems);
    return event.problems.length === 0 ? dim(line) : red(line);
  }
  if (event.type === 'sync_failed') {
    return red(`The files did not sync: ${event.reason}`);
  }
  const lines = describeWaiting(event);
  return lines.length === 0 ? undefined : red(lines.join('\n'));
}

function describeWatchNote({ isStop, job, text }: UdonEvent & { type: 'watch_note' }): string {
  return red(`${job} ${isStop ? 'stopped the step' : 'has a note'}: ${text}`);
}

function describeEnd({ outcome, reason }: UdonEvent & { type: 'turn_ended' }): string | undefined {
  if (outcome === 'failed') {
    return red(`Failed: ${reason ?? 'unknown reason'}`);
  }
  return outcome === 'aborted' ? dim('Stopped.') : undefined;
}

function dim(text: string): string {
  return `${styleText('dim', clean(text), { stream: process.stdout })}\n`;
}

function red(text: string): string {
  return `${styleText('red', clean(text), { stream: process.stdout })}\n`;
}

function shorten(text: string): string {
  const line = text.replaceAll(/\s+/gu, ' ').trim();
  return line.length > MAX_TARGET ? `${line.slice(0, MAX_TARGET - 1)}…` : line;
}
