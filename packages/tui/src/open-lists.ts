import type { FileQuestion } from '@udon/events';

import { ListPanel } from './list-panel.ts';
import type { PanelHost } from './panel.ts';
import type { Talk } from './talk.ts';
import { toLine } from './text.ts';

const CHOICES = ['developer', 'agent'] as const;

/** Opens the list of the files that wait. Each file has one line for each answer. */
export function openQuestions(host: PanelHost, talk: Talk): void {
  const { questions } = talk.transcript;
  const deleted = questions.filter(({ kind }) => kind === 'many-deleted');
  // One answer settles all files that the agent deleted at once, so they are one thing in the list.
  const asked = questions.filter((one) => one.kind !== 'many-deleted' || one === deleted[0]);
  const rows = asked.flatMap(({ kind, path: file }) =>
    CHOICES.map((choice) => ({
      choice,
      files: kind === 'many-deleted' ? deleted.map((one) => one.path) : [file],
      hint: describeChoice(choice, kind),
      id: `${choice}:${file}`,
      text: kind === 'many-deleted' ? `${deleted.length} deleted files` : toLine(file),
    })),
  );
  const panel = new ListPanel(host.context, host.theme, {
    keys: 'enter answers   esc closes',
    onChoose: ({ id }) => {
      const row = rows.find((one) => one.id === id);
      host.close();
      if (row !== undefined) {
        void talk.files.settle(row.files, row.choice);
      }
    },
    title: 'Files that wait for you',
  });
  host.open(panel);
  panel.show(rows);
}

/** Udon cannot keep a file equal on both sides and also private. */
function describeChoice(choice: (typeof CHOICES)[number], kind: FileQuestion['kind']): string {
  if (kind === 'many-deleted') {
    return choice === 'developer' ? 'keep them' : 'delete them here too';
  }
  if (choice === 'developer') {
    return 'keep yours';
  }
  return kind === 'in-the-way' ? "take the agent's, share from now on" : "take the agent's";
}
