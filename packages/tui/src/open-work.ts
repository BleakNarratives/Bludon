import type { CommandHost } from './command-host.ts';
import type { CommandName } from './commands.ts';
import { openDelivery } from './delivery-panel.ts';
import { openFlow } from './flow-panel.ts';
import { openOldWork } from './old-work-panel.ts';
import { openCheck } from './open-check.ts';
import { openDecisions } from './open-decisions.ts';
import { openFleet } from './open-fleet.ts';
import { openQuestions } from './open-lists.ts';
import { setUp } from './open-setup.ts';

const COMMANDS = [
  'apply',
  'care',
  'check',
  'clean',
  'decisions',
  'flow',
  'questions',
  'setup',
  'fleet',
] as const;
type WorkCommand = (typeof COMMANDS)[number];

export function isWork(command: CommandName): command is WorkCommand {
  return COMMANDS.some((one) => one === command);
}

/** Opens what the agent did, and what it left for the developer. */
export function openWork(command: WorkCommand, host: CommandHost): void {
  switch (command) {
    case 'apply': {
      void openDelivery(host, host.talk);
      break;
    }
    case 'check': {
      openCheck(host);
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
    case 'care': {
      host.view.tell('write /care and what matters to you, or what to change about it');
      break;
    }
    case 'flow': {
      openFlow(host);
      break;
    }
    case 'questions': {
      openQuestions(host, host.talk);
      break;
    }
    case 'setup': {
      void setUp(host);
      break;
    }
    case 'fleet': {
      openFleet(host);
      break;
    }
  }
}
