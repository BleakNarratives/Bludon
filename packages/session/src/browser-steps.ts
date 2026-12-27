import type { BrowserStep } from '@udon/provider-api';
import { z } from 'zod';

const on = z.string();
const text = z.string();
const step = z.discriminatedUnion('do', [
  z.strictObject({ do: z.enum(['back', 'look', 'read', 'screenshot']) }),
  z.strictObject({ do: z.literal('click'), on }),
  z.strictObject({ do: z.enum(['fill', 'select']), on, text }),
  z.strictObject({ do: z.literal('open'), url: z.string() }),
  z.strictObject({ do: z.literal('press'), key: z.string() }),
  z.strictObject({ do: z.literal('scroll'), to: z.enum(['down', 'up']) }),
  z.strictObject({ do: z.literal('wait'), text }),
]);
export const browserCall = z.strictObject({ steps: z.array(step).nonempty() });

const LOOKS: ReadonlySet<BrowserStep['do']> = new Set([
  'look',
  'read',
  'screenshot',
  'scroll',
  'wait',
]);

/** Nothing on the page or on the web changes through these steps. */
export function onlyLooks(steps: readonly BrowserStep[]): boolean {
  return steps.every((one) => LOOKS.has(one.do));
}

/** One line for each step, as a person reads it. */
export function describeSteps(steps: readonly BrowserStep[]): string {
  return steps.map(({ do: name, ...rest }) => [name, ...Object.values(rest)].join(' ')).join('\n');
}
