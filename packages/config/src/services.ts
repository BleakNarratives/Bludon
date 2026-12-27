import { z } from 'zod';

import { cutPart, writePart } from './file-part.ts';
import { parseYaml } from './yaml.ts';

const KEY = 'services';
const LOCAL = new Set(['127.0.0.1', '[::1]', 'localhost']);

/** A key of the developer goes to this address, so nobody on the way may read it. */
const address = z.url().refine((url) => isSafe(url), {
  error: 'The address of a service starts with https://.',
});

/** The values can name variables of the developer, for example `Bearer ${GITHUB_TOKEN}`. */
const values = z.record(z.string(), z.string());

const place = z.union([
  address.transform((url) => ({ url })),
  z.strictObject({ headers: values.optional(), url: address }),
  z.strictObject({
    args: z.array(z.string()).optional(),
    command: z.string().min(1),
    env: values.optional(),
  }),
]);

/** Services that the agent can use over MCP: `linear: https://mcp.linear.app/mcp`. */
export const services = z.record(
  z.string().regex(/^[\w-]+$/u, 'The name of a service has only letters, numbers, "_" and "-".'),
  place,
);

export type ServicePlace = z.infer<typeof place>;

export interface Service {
  readonly name: string;
  readonly place: ServicePlace;
}

export function listServices(found: z.infer<typeof services>): readonly Service[] {
  return Object.entries(found).map(([name, one]) => ({ name, place: one }));
}

/** Puts these services into the text of the personal file, or takes them out with `undefined`. */
export function writeServices(
  before: string,
  changes: Readonly<Record<string, object | string | undefined>>,
): string {
  const { text } = cutPart(before, KEY);
  const old = z
    .object({ [KEY]: z.record(z.string(), z.unknown()).nullish() })
    .parse(text === '' ? {} : parseYaml(text, KEY))[KEY];
  const next = Object.fromEntries(
    Object.entries({ ...old, ...changes }).filter(([, value]) => value !== undefined),
  );
  services.parse(next);
  if (Bun.deepEquals(next, old ?? {})) {
    return before;
  }
  return writePart(before, KEY, Object.keys(next).length === 0 ? undefined : next);
}

function isSafe(url: string): boolean {
  const { hostname, protocol } = new URL(url);
  return protocol === 'https:' || (protocol === 'http:' && LOCAL.has(hostname));
}
