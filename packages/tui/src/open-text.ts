import type { CommandHost } from './command-host.ts';
import { openSideNote } from './open-side-note.ts';
import { createChanges, createHelp, createLog, TextPanel } from './text-panel.ts';

/** Opens what a command only shows. */
export function openText(command: 'changes' | 'help' | 'log' | 'note', host: CommandHost): void {
  if (command === 'note') {
    openSideNote(host);
    return;
  }
  const { items } = host.talk.transcript;
  const { content, title } = {
    changes: { content: createChanges(items), title: 'Changes' },
    help: { content: createHelp, title: 'Keys' },
    log: { content: createLog(items), title: 'Log' },
  }[command];
  host.open(new TextPanel(host.context, host.theme, { content, title }));
}
