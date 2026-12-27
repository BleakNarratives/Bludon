import { defineTool } from '@earendil-works/pi-coding-agent';
import { JOBS_FILE } from '@udon/config';
import type { NewFleetRules } from '@udon/config';
import { Type } from 'typebox';

const { Array: array, Boolean: boolean, Object: object, Optional: optional, String: string } = Type;

/** What the agent of the chat knows when the developer wants to talk about the rules for fleets. */
export const SETUP = `The developer wants to decide how fleets work in this project. In a fleet, an expensive model leads: it splits a request into parts. Many cheap agents write the parts at the same moment. Other cheap agents, the checks, read along and look for mistakes. The file ${JOBS_FILE} holds the rules, and you write it together with the developer.

1. Look at the project first, so that you ask nothing that the files answer: its folders, its tests, its AGENTS.md, and what often breaks in its history.
2. Propose rules in your answer, in the language of the developer:
   - The split: what one part is here, which things always belong together, and what must not be split. It holds for every request, so name no single task.
   - 2 to 5 checks. Each one has one small responsibility, in one sentence that a weak model can judge from the code that a writer writes. A check opens no file and runs nothing. Leave out what a compiler, a linter or a test finds already. Say for each one what goes wrong without it.
   - Whether the lead can add checks of its own for a request. Usually yes.
   When a fleet ran in this conversation, look at which findings helped and which were dropped, and use that.
3. Ask at most 3 short questions, only about what the project cannot tell: most of all which mistakes hurt most. Then stop and wait for the answer.
4. When the developer agrees, call save_fleet_rules. Udon shows them the file and writes it after their yes. Never write that file yourself.`;

const MODEL = `A name under "models" in ${JOBS_FILE}. Leave it out for a small model`;
const CHECK = object({
  lookFor: string({ description: 'Its one responsibility, in one sentence' }),
  model: optional(string({ description: MODEL })),
  name: string({ description: 'Short, with letters, digits, "-" and "_"' }),
});

export type SaveFleet = (rules: NewFleetRules, signal: AbortSignal) => Promise<void>;

/** Lets the agent propose the rules for fleets. Only the developer can put them into the project. */
export function createFleetRulesTool(save: SaveFleet): ReturnType<typeof defineTool> {
  return defineTool({
    description: `Proposes how fleets of many agents split and check their work in this project. Udon asks the developer, and writes the "fleet" part of ${JOBS_FILE} after a yes. Call it only when the developer wants to change these rules, and after you talked about them.`,
    execute: async (...call) => {
      const [, { auto, checks, split }, signal] = call;
      await save({ auto, checks, split }, signal ?? new AbortController().signal);
      const text = `The developer said yes, and the rules are in ${JOBS_FILE} of the project now. The next fleet uses them.`;
      return { content: [{ text, type: 'text' }], details: undefined };
    },
    label: 'Rules for fleets',
    name: 'save_fleet_rules',
    parameters: object({
      auto: boolean({ description: 'The lead can add checks of its own for a request' }),
      checks: array(CHECK),
      split: string({ description: 'How the lead splits every request, in a few sentences' }),
    }),
  });
}
