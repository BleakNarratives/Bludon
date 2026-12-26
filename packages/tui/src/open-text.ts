import type { CommandHost } from './command-host.ts';
import { createFiles } from './file-changes.ts';
import { openSideNote } from './open-side-note.ts';
import { createChanges, createHelp, createLog, TextPanel } from './text-panel.ts';
import type { Content } from './text-panel.ts';

/** Opens what a command only shows. */
export function openText(command: 'changes' | 'help' | 'log' | 'note', host: CommandHost): void {
  switch (command) {
    case 'note': {
      openSideNote(host);
      break;
    }
    case 'changes': {
      void openChanges(host);
      break;
    }
    case 'help': {
      open(host, createHelp, 'Keys');
      break;
    }
    case 'log': {
      open(host, createLog(host.talk.transcript.items), 'Log');
      break;
    }
  }
}

/** The files say more than the tools: a command changes files too, and so does another agent. */
async function openChanges(host: CommandHost): Promise<void> {
  const { talk } = host;
  // A session that nobody needed yet does not open for this.
  const files = talk.isNew ? [] : await talk.ask(async ({ listChanges }) => listChanges());
  const content =
    files === undefined || files.length === 0
      ? createChanges(talk.transcript.items)
      : await createFiles(files);
  if (talk === host.talk) {
    open(host, content, 'Changes since the start of the session');
  }
}

function open(host: CommandHost, content: Content, title: string): void {
  host.open(new TextPanel(host.context, host.theme, { content, title }));
}
