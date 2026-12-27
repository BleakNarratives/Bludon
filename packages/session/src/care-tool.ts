import { defineTool } from '@earendil-works/pi-coding-agent';
import { JOBS_FILE } from '@udon/config';
import { Type } from 'typebox';

import type { Cares } from './care-text.ts';

const { Array: array, Object: object, Optional: optional, String: string } = Type;

const POINT = object({
  lookFor: string({ description: 'The one thing to look for, in one or two sentences' }),
  model: optional(
    string({ description: 'A name under "models". Leave it out for a small model, the usual way' }),
  ),
  name: string({ description: 'Short, with letters, digits, "-" and "_"' }),
});

export type SaveCares = (cares: Cares, signal: AbortSignal) => Promise<void>;

/** Lets the agent propose what the watchers look for. Only the developer can change that list. */
export function createCareTool(save: SaveCares): ReturnType<typeof defineTool> {
  return defineTool({
    description: `Proposes what the agents that watch your work look for. Udon asks the developer, and after a yes it writes the points of the team into ${JOBS_FILE} and those of the developer on their computer. Give all points, because a point that is missing goes away. Call it only when the developer wants to change the list, and after you talked about it.`,
    execute: async (...call) => {
      const [, { personal, team }, signal] = call;
      await save({ personal, team }, signal ?? new AbortController().signal);
      const text = 'The developer said yes. The watchers look for these points from now on.';
      return { content: [{ text, type: 'text' }], details: undefined };
    },
    label: 'What matters to you',
    name: 'save_cares',
    parameters: object({
      personal: array(POINT, { description: 'What only this developer wants, in every project' }),
      team: array(POINT, { description: 'What is about this project' }),
    }),
  });
}
