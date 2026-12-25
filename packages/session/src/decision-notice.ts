import type { Decision } from '@udon/events';

const END = 'That work is done. Read these files again before you change them.';

/** Tells the main agent what another agent changed for the developer. Empty when it knows all. */
export function writeDecisionNotice(changed: readonly Decision[]): string {
  if (changed.length === 0) {
    return '';
  }
  const lines = changed.map(
    ({ at, files, title, ways }) =>
      `- "${title}": the developer wants "${ways[at] ?? ''}" instead. Changed files: ${files.join(', ')}`,
  );
  return `[Udon] The developer took another way for these decisions of yours:\n${lines.join('\n')}\n${END}\n\n`;
}

/** Leaves out what Udon told the agent, because the developer did not write it. */
export function dropDecisionNotice(message: string): string {
  const end = message.indexOf(END);
  return end === -1 ? message : message.slice(end + END.length).trimStart();
}
