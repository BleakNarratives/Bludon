import { z } from 'zod';

const fleetPart = z.strictObject({
  /** In milliseconds since 1970, as all times here. Null while it is not ready. */
  endedAt: z.number().nullable(),
  files: z.array(z.string()),
  name: z.string(),
  /** How many tokens its agent has written. */
  outputTokens: z.number(),
  /** What it asks the lead, or why it failed. Empty in the other states. */
  problem: z.string(),
  startedAt: z.number().nullable(),
  /** `next` has no place to work yet. `stopped` did not end. */
  state: z.enum(['asks', 'done', 'failed', 'next', 'stopped', 'works']),
});

const fleetCheck = z.strictObject({
  lookFor: z.string(),
  name: z.string(),
  /** The parts that it reads. Empty for all of them. */
  parts: z.array(z.string()),
  /** Why it does not read them. Empty when it does. */
  problem: z.string(),
});

const fleetFinding = z.strictObject({
  /** The name of the check that found it. */
  check: z.string(),
  id: z.number(),
  part: z.string(),
  /** The lead has not read it yet, or gave it to the writer, or did not agree. */
  state: z.enum(['dropped', 'new', 'sent']),
  text: z.string(),
});

export const fleet = z.strictObject({
  /** The agents that read the parts while they are written. */
  checks: z.array(fleetCheck),
  endedAt: z.number().nullable(),
  findings: z.array(fleetFinding),
  /** The name of the model that writes the parts. */
  model: z.string(),
  parts: z.array(fleetPart),
  /** What the developer asked for. */
  request: z.string(),
  /** What the lead does: it writes the plan, it waits for the others, or it brings all together. */
  stage: z.enum(['joins', 'plans', 'waits']),
  startedAt: z.number(),
});

/** Something that an agent of the fleet does. It comes again with the same number while it grows. */
export const partNews = z.strictObject({
  isOpen: z.boolean(),
  /** How many characters of the text before stay. `text` comes after them. */
  keep: z.number(),
  /** `lead` and `developer` are what these two told this agent. */
  kind: z.enum(['developer', 'lead', 'message', 'result', 'thinking', 'tool-call']),
  part: z.string(),
  piece: z.number(),
  text: z.string(),
});

export type FleetCheck = Readonly<z.infer<typeof fleetCheck>>;
export type FleetFinding = Readonly<z.infer<typeof fleetFinding>>;
export type FleetPart = Readonly<z.infer<typeof fleetPart>>;
/** Many agents that write one request at the same moment, and the lead that plans it. */
export type Fleet = Readonly<z.infer<typeof fleet>>;
export type PartNews = Readonly<z.infer<typeof partNews>>;
export type Piece = Pick<PartNews, 'isOpen' | 'kind' | 'text'>;

/** Older work is in the files. */
const MAX_PIECES = 200;

/** What each agent of a fleet did, put together from its news. */
export class FleetStory {
  readonly #parts = new Map<string, Map<number, Piece>>();
  #startedAt = 0;

  /** The same news again, for a screen that comes later. */
  public get news(): readonly PartNews[] {
    return this.#parts
      .entries()
      .flatMap(([part, pieces]) =>
        pieces
          .entries()
          .map(([piece, { isOpen, kind, text }]) => ({ isOpen, keep: 0, kind, part, piece, text })),
      )
      .toArray();
  }

  /** Another fleet starts with nothing. */
  public enter({ startedAt }: Fleet): void {
    if (startedAt !== this.#startedAt) {
      this.#startedAt = startedAt;
      this.#parts.clear();
    }
  }

  public add({ isOpen, keep, kind, part, piece, text }: PartNews): void {
    const pieces = this.#parts.get(part) ?? new Map<number, Piece>();
    this.#parts.set(part, pieces);
    const before = pieces.get(piece)?.text ?? '';
    pieces.set(piece, { isOpen, kind, text: before.slice(0, keep) + text });
    const [oldest] = pieces.keys();
    if (pieces.size > MAX_PIECES && oldest !== undefined) {
      pieces.delete(oldest);
    }
  }

  public read(part: string): readonly Piece[] {
    return [...(this.#parts.get(part)?.values() ?? [])];
  }
}
