import type { CommandHost } from './command-host.ts';
import { ListPanel } from './list-panel.ts';
import { toLine } from './text.ts';

/** Lists the old sessions that hold work. The developer goes on with one, or deletes its work. */
export async function openOldWork(host: CommandHost): Promise<void> {
  const panel = new ListPanel(host.context, host.theme, {
    keys: 'enter chooses   esc closes',
    onChoose: ({ id, text }) => {
      host.close();
      const sessionId = id.slice(id.indexOf(':') + 1);
      if (id.startsWith('open:')) {
        void host.startSession(sessionId);
      } else {
        askToDelete(host, sessionId, text);
      }
    },
    title: 'Old sessions that hold work',
  });
  host.open(panel);
  try {
    const [found, sessions] = await Promise.all([
      host.backend.cleanUp(),
      host.backend.listSessions(),
    ]);
    if (!host.isOpen(panel)) {
      return;
    }
    const format = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
    panel.show(
      found.flatMap(({ sessionId, usedAt }) => {
        const title = sessions.find(({ id }) => id === sessionId)?.title ?? sessionId;
        const text = `${format.format(usedAt)}  ${toLine(title)}`;
        return [
          { hint: 'go on with it', id: `open:${sessionId}`, text },
          { hint: 'delete its work', id: `delete:${sessionId}`, text },
        ];
      }),
    );
  } catch (error) {
    fail(host, error);
  }
}

function askToDelete(host: CommandHost, sessionId: string, title: string): void {
  const panel = new ListPanel(host.context, host.theme, {
    keys: 'enter chooses   esc closes',
    onChoose: ({ id }) => {
      host.close();
      if (id === 'delete') {
        void deleteWork(host, sessionId);
      }
    },
    title: 'Delete work that is nowhere else?',
  });
  host.open(panel);
  panel.show([
    { hint: title, id: 'keep', text: 'keep it' },
    { hint: 'for good', id: 'delete', text: 'delete it' },
  ]);
}

async function deleteWork(host: CommandHost, sessionId: string): Promise<void> {
  try {
    await host.backend.deleteWork(sessionId);
    host.view.tell('deleted');
  } catch (error) {
    fail(host, error);
  }
}

function fail({ talk, view }: CommandHost, error: unknown): void {
  talk.transcript.note(error instanceof Error ? error.message : String(error), true);
  view.chat.update();
}
