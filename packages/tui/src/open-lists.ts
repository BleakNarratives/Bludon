import type { FileQuestion } from '@udon/events';

import { ListPanel } from './list-panel.ts';
import type { PanelHost } from './panel.ts';
import type { Talk } from './talk.ts';
import { toLine } from './text.ts';

const CHOICES = ['developer', 'agent'] as const;

/** Opens the list of the files that wait. Each file has one line for each answer. */
export function openQuestions(host: PanelHost, talk: Talk): void {
  const rows = talk.transcript.questions.flatMap(({ kind, path: file }) =>
    CHOICES.map((choice) => ({
      choice,
      file,
      hint: describeChoice(choice, kind),
      id: `${choice}:${file}`,
      text: toLine(file),
    })),
  );
  const panel = new ListPanel(host.context, host.theme, {
    keys: 'enter answers   esc closes',
    onChoose: ({ id }) => {
      const row = rows.find((one) => one.id === id);
      host.close();
      if (row !== undefined) {
        void talk.files.settle(row.file, row.choice);
      }
    },
    title: 'Files that wait for you',
  });
  host.open(panel);
  panel.show(rows);
}

/** Udon cannot keep a file equal on both sides and also private. */
function describeChoice(choice: (typeof CHOICES)[number], kind: FileQuestion['kind']): string {
  if (choice === 'developer') {
    return 'keep yours';
  }
  return kind === 'in-the-way' ? "take the agent's, share from now on" : "take the agent's";
}
