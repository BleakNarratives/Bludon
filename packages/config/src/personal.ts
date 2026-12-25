import path from 'node:path';

import { z } from 'zod';

const FILE = 'config.yaml';

/** More is hard to follow for a person. */
const AT_ONCE = 3;
const MINUTES = 60;
/** A timer cannot wait much longer than three weeks. */
const MAX_MINUTES = 30_000;

const config = z.strictObject({
  /** The sessions that work without a screen. */
  background: z
    .strictObject({
      /** So many work at the same time, and the others wait. */
      'at-once': z.int().positive().default(AT_ONCE),
      /** A session that worked so long stops and waits for the developer. */
      minutes: z.number().positive().max(MAX_MINUTES).default(MINUTES),
    })
    .prefault({}),
  /** Checks the project in a clean sandbox on this computer after each turn that changed a file. */
  'check-after-turn': z.boolean().default(true),
  /** A second look at the work finds what the developer may have missed. It costs model calls. */
  'side-notes': z.boolean().default(true),
});

export type Config = Readonly<z.infer<typeof config>>;

/** Reads the personal config from the folder of Udon. Without the file, each value is the usual one. */
export async function readConfig(home: string): Promise<Config> {
  const place = path.join(home, FILE);
  const file = Bun.file(place);
  const text = (await file.exists()) ? await file.text() : '';
  const result = config.safeParse(parse(text, place));
  if (!result.success) {
    throw new Error(`${place} is not valid:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}

function parse(text: string, place: string): unknown {
  try {
    return Bun.YAML.parse(text) ?? {};
  } catch (error) {
    throw new Error(`${place} is no valid YAML.`, { cause: error });
  }
}
