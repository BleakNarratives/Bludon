import { createLine } from './text-panel.ts';
import type { WaitingQuestion } from './waiting-question.ts';

/** Asks before the files of a project leave this computer. */
export async function askRemote(
  waiting: WaitingQuestion,
  place: string,
  signal: AbortSignal,
): Promise<boolean> {
  const lines = [
    `The agent will work on a computer of ${place}, not on yours. These go there:`,
    '',
    'the files of this project and its last 100 commits',
    'the secrets of its recipe, when you allow them',
    '',
    'Files that git ignores stay here. Your login for the model stays here too.',
    `${place} can cost money. The machine sleeps when you close the session.`,
    'Udon asks this once for each project.',
  ];
  return waiting.ask(
    {
      content: (context, theme) =>
        lines.map((line) => createLine(context, theme, [line || ' ', ''])),
      no: 'keeps it here',
      title: `Send this project to ${place}?`,
      yes: 'sends it',
    },
    signal,
  );
}
