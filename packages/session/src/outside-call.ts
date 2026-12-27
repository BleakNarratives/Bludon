import type { CallQuestion } from '@udon/events';

import { browserCall, describeSteps, onlyLooks } from './browser-steps.ts';

const INDENT = 2;
/** The start of the names that Pi gives to the tools of services. */
const SERVICE = 'mcp__';

/** No sandbox holds a service. */
export function isService(tool: string): boolean {
  return tool.startsWith(SERVICE);
}

/** A step that does more than look, in a browser or in another program. */
export function isStepOutside(tool: string, input: unknown): boolean {
  return describeOutside(tool, input) !== undefined;
}

/** What the developer reads before such a step. Gives nothing for all other steps. */
export function describeOutside(tool: string, input: unknown): CallQuestion | undefined {
  if (isService(tool)) {
    return { lines: [], target: `${tool} ${JSON.stringify(input, null, INDENT)}`, tool: 'service' };
  }
  if (tool === 'computer') {
    return { lines: [], target: JSON.stringify(input, null, INDENT), tool };
  }
  if (tool !== 'browser') {
    return undefined;
  }
  const { data } = browserCall.safeParse(input);
  if (data === undefined) {
    return { lines: [], target: JSON.stringify(input), tool };
  }
  return onlyLooks(data.steps) ? undefined : { lines: [], target: describeSteps(data.steps), tool };
}
