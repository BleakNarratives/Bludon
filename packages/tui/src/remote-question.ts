import { createSections } from './sections.ts';
import type { WaitingQuestion } from './waiting-question.ts';

/** Asks before the files of a project leave this computer. */
export async function askRemote(
  waiting: WaitingQuestion,
  place: string,
  signal: AbortSignal,
): Promise<boolean> {
  const sections = [
    {
      lines: [
        'the files of this project',
        'its last 100 commits',
        'the secrets of its recipe, if you allow them',
      ],
      title: `Goes to a computer of ${place}`,
    },
    {
      lines: [
        'with a recipe: a copy of the machine, and the project in it',
        'also after you delete the sandbox',
      ],
      title: 'Stays there for 30 days',
    },
    { lines: ['files that git ignores', 'your login for the model'], title: 'Stays here' },
    {
      lines: ['It can cost money.', 'The machine sleeps when you close the session.'],
      title: 'Cost',
    },
    { lines: ['Udon asks this once for each project.'], title: 'Only once' },
  ];
  return waiting.ask(
    {
      content: (context, theme) => createSections(context, theme, sections),
      no: 'keeps it here',
      title: `Send this project to ${place}?`,
      yes: 'sends it',
    },
    signal,
  );
}
