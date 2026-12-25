import type { AgentSession } from '@earendil-works/pi-coding-agent';
import { clean } from '@udon/events';

import { readText } from './translate.ts';

const MAX_ARGUMENT_CHARS = 6000;
const MAX_RESULT_CHARS = 1500;
/** The end of long work is enough, because somebody looked at its start before. */
const MAX_WORK_CHARS = 60_000;
/** A shorter line is in every file, so it shows nothing. */
const MIN_PROOF_CHARS = 8;

/** A part of the work, for a model that looks at it from the side. */
export interface Part {
  readonly who: 'Agent' | 'Developer' | 'Step';
  readonly text: string;
}

export function describeWork(messages: AgentSession['messages']): readonly Part[] {
  return messages.flatMap((message): readonly Part[] => {
    const text = readText(message);
    if (message.role === 'user') {
      return [{ text, who: 'Developer' }];
    }
    if (message.role === 'toolResult') {
      return [{ text: `Result: ${text.slice(-MAX_RESULT_CHARS)}`, who: 'Step' }];
    }
    if (message.role !== 'assistant') {
      return [];
    }
    const calls = message.content
      .filter((part) => part.type === 'toolCall')
      .map((call): Part => {
        const what = describeArguments(call.arguments).slice(0, MAX_ARGUMENT_CHARS);
        return { text: `${call.name}\n${what}`, who: 'Step' };
      });
    return text === '' ? calls : [{ text, who: 'Agent' }, ...calls];
  });
}

export function writeWork(work: readonly Part[]): string {
  return work
    .map(({ text, who }) => `${who}: ${text}`)
    .join('\n\n')
    .slice(-MAX_WORK_CHARS);
}

/** Puts texts apart. Nobody can guess the names, so the output of a command cannot end its own part. */
export function createWrapper(): (name: string, text: string) => string {
  const id = Bun.randomUUIDv7();
  return (name, text) => `<${name}-${id}>\n${text}\n</${name}-${id}>`;
}

/** A model can invent things, so the line that it names must be in what the agent did. */
export function isInSteps(proof: string, work: readonly Part[]): boolean {
  return (
    proof.length >= MIN_PROOF_CHARS &&
    work.some(({ text, who }) => who === 'Step' && toPlainLine(text).includes(proof))
  );
}

/** One line without anything that could control the terminal. */
export function toPlainLine(text: string): string {
  return clean(text).replaceAll(/\s+/gu, ' ').trim();
}

/** Keeps the lines of a text as they are, so that the model can copy one. */
function describeArguments(value: unknown): string {
  if (typeof value !== 'object' || value === null) {
    return String(value);
  }
  return Object.entries(value)
    .map(([name, part]) => `${name}: ${describeArguments(part)}`)
    .join('\n');
}
