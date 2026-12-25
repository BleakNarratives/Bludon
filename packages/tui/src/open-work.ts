import type { CommandHost } from './command-host.ts';
import { openDelivery } from './delivery-panel.ts';
import { openOldWork } from './old-work-panel.ts';
import { openDecisions } from './open-decisions.ts';
import { openQuestions } from './open-lists.ts';

/** Opens what the agent did, and what it left for the developer. */
export function openWork(
  command: 'apply' | 'clean' | 'decisions' | 'questions',
  host: CommandHost,
): void {
  switch (command) {
    case 'apply': {
      void openDelivery(host, host.talk);
      break;
    }
    case 'clean': {
      void openOldWork(host);
      break;
    }
    case 'decisions': {
      openDecisions(host);
      break;
    }
    case 'questions': {
      openQuestions(host, host.talk);
      break;
    }
  }
}
