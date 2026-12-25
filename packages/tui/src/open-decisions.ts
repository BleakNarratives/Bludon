import type { CommandHost } from './command-host.ts';
import { DecisionsPanel } from './decisions-panel.ts';

/** Opens what the agent decided without the developer. */
export function openDecisions(host: CommandHost): void {
  const { talk } = host;
  host.open(
    new DecisionsPanel(host.context, host.theme, {
      findObstacle: () =>
        talk.isWorking ? 'The agent works now. Change it when the turn has ended.' : undefined,
      onChange: (id, way) => {
        void talk.ask(async (conversation) => conversation.changeDecision(id, way));
      },
      onKeep: (ids) => {
        void talk.ask(async (conversation) => conversation.keepDecisions(ids));
      },
      onStop: () => {
        void talk.ask(async (conversation) => conversation.stopDecision());
      },
      read: () => talk.transcript.facts.decisions ?? [],
    }),
  );
}
