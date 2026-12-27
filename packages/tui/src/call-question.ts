import type { CallQuestion } from '@udon/events';

import { createDetail } from './action-view.ts';
import type { AwayQuestion } from './backend.ts';
import { createSections } from './sections.ts';
import { toLine } from './text.ts';
import type { WaitingQuestion } from './waiting-question.ts';

const HEX = 16;
const NAMES = {
  bash: { target: 'Command', title: 'Run this command?', yes: 'runs it' },
  browser: { target: 'Steps', title: 'Do this in the browser?', yes: 'does it' },
  computer: { target: 'Steps', title: 'Do this in your programs?', yes: 'does it' },
  edit: { target: 'File', title: 'Change this file?', yes: 'changes it' },
  service: { target: 'Tool', title: 'Do this in a service?', yes: 'does it' },
  write: { target: 'File', title: 'Write this file?', yes: 'writes it' },
} as const;

/** Asks before a step of an agent, in manual mode. */
export async function askCall(
  waiting: WaitingQuestion,
  { lines, target, tool }: CallQuestion,
  signal: AbortSignal,
): Promise<boolean> {
  const { target: name, title, yes } = NAMES[tool];
  const once = {
    lines: ['Udon does not ask again for this command in this session.'],
    title: 'After a yes',
  };
  const sections = [
    { lines: show(target).split('\n'), title: name },
    ...(tool === 'bash' ? [once] : []),
  ];
  return waiting.ask(
    {
      content: (context, theme) => [
        ...createSections(context, theme, sections),
        createDetail(
          lines.map((line) => show(line)),
          { context, theme },
        ),
      ],
      no: 'does not',
      title,
      yes,
    },
    signal,
  );
}

/** Says in one line what an agent without a screen wants to know. */
export function describeAway(question: AwayQuestion): string {
  if (question.kind === 'spending') {
    return `It asks: ${question.spending.used?.[0] ?? 'Your limit is reached.'}`;
  }
  const { target, tool } = question.call;
  return `It asks: ${NAMES[tool].title} ${toLine(show(target))}`;
}

/** The developer must see all that runs, so a character that hides or turns text shows its number. */
function show(text: string): string {
  return text.replaceAll(
    /[^\P{C}\n\t]/gu,
    (sign) => `\\u{${sign.codePointAt(0)?.toString(HEX) ?? ''}}`,
  );
}
