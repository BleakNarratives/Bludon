/**
 * Writes the list of services that the developer can connect with one choice. It comes from the
 * connector directory of Claude, which has no documentation, so Udon keeps a copy and never asks for it.
 * `bun run services` brings the copy up to date.
 */
import { z } from 'zod';

const SOURCE = 'https://api.anthropic.com/api/directory/servers';
const FILE = new URL('../apps/cli/src/service-list.json', import.meta.url);
/** Our own service stands first. */
const OWN = [
  {
    about: 'Measures how you work with AI, from real traffic',
    name: 'Reyz',
    places: [{ label: 'Reyz', url: 'https://mcp.reyz.ai/mcp' }],
  },
];

const place = z.object({ label: z.string(), url: z.string() });
const field = z.object({ field: z.string(), sourceUrl: z.string().nullish() });
const remotePart = z.object({
  requiredFields: z.array(field).nullish(),
  transport: z.string().nullish(),
  url: z.string().nullish(),
  urlOptions: z.array(place).nullish(),
});
const server = z.object({
  name: z.string(),
  oneLiner: z.string().nullish(),
  popularityRank: z.number().default(Number.MAX_SAFE_INTEGER),
  remote: remotePart.nullish(),
});
const page = z.object({ nextCursor: z.string().nullish(), servers: z.array(server) });
type Found = z.infer<typeof server>;

async function readAll(cursor?: string): Promise<readonly Found[]> {
  const query = cursor === undefined ? '' : `?${new URLSearchParams({ cursor }).toString()}`;
  const answer = await fetch(`${SOURCE}${query}`);
  const { nextCursor: next, servers } = page.parse(toCamelCase(await answer.json()));
  return [...servers, ...(typeof next === 'string' ? await readAll(next) : [])];
}

/** The directory writes `one_liner`, and our code writes `oneLiner`. */
function toCamelCase(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((one) => toCamelCase(one));
  }
  if (typeof value !== 'object' || value === null) {
    return value;
  }
  const entries = Object.entries(value).map(([key, one]) => [
    key.replaceAll(/_[a-z]/gu, (part) => part.slice(1).toUpperCase()),
    toCamelCase(one),
  ]);
  return Object.fromEntries(entries);
}

/** One that runs as a program, or that speaks the old protocol, is not for Udon. */
function describe({ name, oneLiner: about, remote }: Found): readonly object[] {
  if (remote === null || remote === undefined || remote.transport === 'sse') {
    return [];
  }
  const { requiredFields: fields, url, urlOptions: options } = remote;
  const help = fields?.find((one) => one.field === 'url')?.sourceUrl;
  const places = typeof url === 'string' ? [{ label: name, url }] : (options ?? []);
  return [
    {
      about: about ?? '',
      name,
      places: places.map((one) => ({ label: one.label, url: one.url })),
      ...(typeof help === 'string' && { help }),
    },
  ];
}

export async function writeList(): Promise<void> {
  const all = await readAll();
  const sorted = all.toSorted((one, other) => one.popularityRank - other.popularityRank);
  await Bun.write(FILE, JSON.stringify([...OWN, ...sorted.flatMap((one) => describe(one))]));
}
