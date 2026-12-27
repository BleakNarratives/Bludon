import { defineTool } from '@earendil-works/pi-coding-agent';
import type { ComputerAction, ComputerProvider } from '@udon/provider-api';
import { Type } from 'typebox';

import { answerFromOutside } from './ability-answer.ts';

const { Any: any, Object: object, Optional: optional, Record: record, String: string } = Type;

type Tool = ReturnType<typeof defineTool>;

/**
 * Two tools, because the developer says yes to each change in manual mode, but not to each look.
 */
export function createComputerTools(computer: ComputerProvider): readonly Tool[] {
  const { actions, looks } = computer;
  return [
    createTool(computer, looks, {
      about:
        'Looks at the programs on the screen of the developer. Look only at the windows that the task needs.',
      label: 'Look at the computer',
      name: 'computer_look',
    }),
    createTool(computer, actions, {
      about:
        'Uses the programs of the developer in the background, with clicks and keys. Take it only when a command or the browser tool cannot do it, and only for what the developer asked for. Never use it on Udon itself, on a terminal, on a password or on a question of the system. Look at the result afterwards.',
      label: 'Use the computer',
      name: 'computer',
    }),
  ];
}

function createTool(
  { run }: ComputerProvider,
  known: readonly ComputerAction[],
  { about, label, name }: Readonly<Record<'about' | 'label' | 'name', string>>,
): Tool {
  const list = known.map((one) => `- ${one.name}: ${one.about}`).join('\n');
  return defineTool({
    description: `${about}\n${list}`,
    execute: async (...call) => {
      const [, { action, input = {} }, signal] = call;
      if (!known.some((one) => one.name === action)) {
        throw new Error(`${name} has no "${action}". It has:\n${list}`);
      }
      return answerFromOutside(await run(action, input, signal));
    },
    executionMode: 'sequential',
    label,
    name,
    parameters: object({
      action: string({ description: 'One name from the list' }),
      input: optional(record(string(), any(), { description: 'What this action takes' })),
    }),
  });
}
