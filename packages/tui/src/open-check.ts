import { CheckPanel } from './check-panel.ts';
import type { CommandHost } from './command-host.ts';

const MESSAGE = 'The check of the project failed in a clean sandbox. Find out why, and repair it.';

/** Opens the last check, and starts the first one. */
export function openCheck(host: CommandHost): void {
  const { talk } = host;
  const order = (what: 'look' | 'run' | 'stop'): void => {
    void talk.ask(async (conversation) => conversation.check(what));
  };
  host.open(
    new CheckPanel(host.context, host.theme, {
      onRun: () => {
        order('run');
      },
      onStop: () => {
        order('stop');
      },
      onTell: () => {
        host.close();
        host.view.composer.putBack([MESSAGE]);
      },
      read: () => talk.transcript.facts.check,
    }),
  );
  order(talk.transcript.facts.check === undefined ? 'run' : 'look');
}
