import type { FileQuestion } from '@udon/events';

import type { Backend } from './backend.ts';
import { ListPanel } from './list-panel.ts';
import type { PanelHost } from './panel.ts';
import type { Talk } from './talk.ts';
import { toLine } from './text.ts';

/** Opens the list of the earlier sessions. */
export async function openSessions(
  host: PanelHost,
  backend: Backend,
  onResume: (id: string) => Promise<void>,
): Promise<void> {
  const panel = new ListPanel(host.context, host.theme, {
    keys: 'enter opens   esc closes',
    onChoose: ({ id }) => {
      host.close();
      void onResume(id);
    },
    title: 'Sessions',
  });
  host.open(panel);
  const sessions = await backend.listSessions();
  if (host.isOpen(panel)) {
    const format = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
    panel.show(
      sessions.map(({ id, title, usedAt }) => ({
        hint: format.format(usedAt),
        id,
        text: toLine(title),
      })),
    );
  }
}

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
        void talk.settle(row.file, row.choice);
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
