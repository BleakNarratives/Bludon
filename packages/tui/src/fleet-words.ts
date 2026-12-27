import { clean } from '@udon/events';
import type { Fleet, FleetCheck, FleetFinding, FleetPart, Piece } from '@udon/events';

import { describeLive, nameLive } from './actions.ts';
import { readCall } from './fleet-pieces.ts';
import { LEAD } from './fleet-watch.ts';
import type { FleetWatch } from './fleet-watch.ts';
import { toLine } from './text.ts';
import type { Role } from './theme.ts';
import type { LiveCall } from './transcript.ts';

const MS_IN_SECOND = 1000;
const SECONDS_IN_MINUTE = 60;
const THOUSAND = 1000;
const DIGITS = 2;
/** After that, an agent that says nothing is worth a look. */
const SILENT_MS = 20_000;

const LOOKS = {
  asks: { role: 'asks', sign: '?', word: 'asks the lead' },
  done: { role: 'ok', sign: '✓', word: 'ready' },
  failed: { role: 'asks', sign: '✗', word: 'failed' },
  next: { role: 'ink', sign: '○', word: 'waits for a place' },
  stopped: { role: 'asks', sign: '■', word: 'stopped' },
  works: { role: 'works', sign: '●', word: 'works' },
} as const satisfies Record<
  FleetPart['state'],
  { readonly role: Role; readonly sign: string; readonly word: string }
>;

const STAGES = {
  joins: 'looks at the parts together',
  plans: 'plans the parts',
  waits: 'waits for the others',
} as const satisfies Record<Fleet['stage'], string>;

/** One agent of a fleet, as the screen shows it. */
export interface FleetRow {
  readonly id: string;
  readonly name: string;
  readonly state: FleetPart['state'];
  readonly role: Role;
  readonly sign: string;
  /** What it does now, or how it ended. */
  readonly text: string;
  /** How long it has worked, and how much it wrote. */
  readonly hint: string;
}

export interface FleetSight {
  /** What the lead calls now. */
  readonly live: LiveCall | undefined;
  readonly now: number;
  readonly fleet: Fleet;
  readonly watch: FleetWatch;
}

/** The lead first, then the parts in the order of the plan, and then the checks. */
export function createFleetRows(sight: FleetSight): readonly FleetRow[] {
  const { fleet } = sight;
  return [
    createLead(sight),
    ...fleet.parts.map((part) => createRow(part, sight)),
    ...fleet.checks.map((check) => createCheckRow(check, fleet)),
  ];
}

/** No part has such a name. */
export function nameCheck({ name }: Pick<FleetCheck, 'name'>): string {
  return `check ${name}`;
}

const VERDICTS = {
  dropped: 'the lead did not agree',
  new: 'the lead has not read it yet',
  sent: 'the lead gave it to the writer',
} as const satisfies Record<FleetFinding['state'], string>;

/** What a check looks for, and all that it found. */
export function describeCheck(check: FleetCheck, { findings }: Fleet): readonly Piece[] {
  const own = findings.filter((finding) => finding.check === check.name);
  return [
    { isOpen: false, kind: 'message', text: `Looks for: ${check.lookFor}` },
    ...own.map(({ part, state, text }) => ({
      isOpen: false,
      kind: 'message' as const,
      text: `${part}: ${text}\n→ ${VERDICTS[state]}`,
    })),
  ];
}

function createCheckRow(check: FleetCheck, { endedAt, findings, parts }: Fleet): FleetRow {
  const { lookFor, name, problem } = check;
  const own = findings.filter((finding) => finding.check === name);
  const count = (state: FleetFinding['state'], word: string): readonly string[] => {
    const { length } = own.filter((finding) => finding.state === state);
    return length === 0 ? [] : [`${length} ${word}`];
  };
  const found = [
    ...count('new', 'for the lead'),
    ...count('sent', 'given to a writer'),
    ...count('dropped', 'dropped'),
  ].join(' · ');
  const isReading =
    endedAt === null &&
    parts.some(
      (part) =>
        part.state === 'works' && (check.parts.length === 0 || check.parts.includes(part.name)),
    );
  const isBad = problem !== '';
  const state = isReading ? 'works' : 'done';
  return {
    hint: isReading ? 'reads along' : '',
    id: nameCheck(check),
    name,
    role: isBad ? 'asks' : 'info',
    sign: isBad ? '!' : '◇',
    state: isBad ? 'failed' : state,
    text: isBad ? problem : found || toLine(lookFor),
  };
}

function createLead({ live, now, fleet }: FleetSight): FleetRow {
  const { endedAt, stage, startedAt } = fleet;
  const state = readLeadState(fleet);
  const word = live === undefined ? STAGES[stage] : describeLive(live);
  const { role, sign } = LOOKS[state];
  return {
    hint: describeTime((endedAt ?? now) - startedAt),
    id: LEAD,
    name: 'lead',
    role,
    sign,
    state,
    text: endedAt === null ? word : LOOKS[state].word,
  };
}

function readLeadState({ endedAt, parts }: Fleet): FleetPart['state'] {
  if (endedAt === null) {
    return 'works';
  }
  return parts.every(({ state }) => state === 'done') ? 'done' : 'stopped';
}

function createRow(part: FleetPart, { now, watch }: FleetSight): FleetRow {
  const { endedAt, name, outputTokens, problem, startedAt, state } = part;
  const { role, sign, word } = LOOKS[state];
  const pieces = watch.read(name);
  const silence = watch.readSilence(name, now);
  const quiet = silence > SILENT_MS ? `  quiet for ${describeTime(silence)}` : '';
  const texts = {
    asks: `asks: ${toLine(problem)}`,
    done: readReport(pieces) ?? word,
    failed: toLine(problem),
    next: word,
    stopped: word,
    works: describeWork(pieces.at(-1)) + quiet,
  };
  const time = startedAt === null ? '' : describeTime((endedAt ?? now) - startedAt);
  const tokens = outputTokens === 0 ? '' : `${describeCount(outputTokens)} tokens  `;
  return { hint: tokens + time, id: name, name, role, sign, state, text: texts[state] };
}

/** The last words of an agent, without the signs of Markdown. */
function readReport(pieces: readonly Piece[]): string | undefined {
  const last = pieces.findLast(({ kind }) => kind === 'message');
  return last && toLine(clean(last.text).replaceAll(/[*`]/gu, ''));
}

function describeWork(piece: Piece | undefined): string {
  if (piece?.kind === 'tool-call') {
    const { target, tool } = readCall(piece.text);
    return `${nameLive(tool)} ${target}`;
  }
  return piece?.kind === 'message' ? 'writes its report' : 'thinks';
}

/** How the agents stand, for example `3 work · 1 asks · 2 ready`. */
export function countParts({ parts }: Fleet): string {
  const count = (states: readonly FleetPart['state'][], word: string): readonly string[] => {
    const { length } = parts.filter(({ state }) => states.includes(state));
    return length === 0 ? [] : [`${length} ${word}`];
  };
  return [
    ...count(['works'], 'at work'),
    ...count(['asks'], 'with a question'),
    ...count(['next'], 'waiting'),
    ...count(['done'], 'ready'),
    ...count(['failed'], 'failed'),
    ...count(['stopped'], 'stopped'),
  ].join(' · ');
}

/** The text of the label under the message box. */
export function nameFleet(
  fleet: Fleet | undefined,
): { readonly role: Role; readonly text: string } | undefined {
  if (fleet?.endedAt !== null) {
    return undefined;
  }
  const { length } = fleet.parts.filter(({ state }) => state === 'done');
  return { role: 'works', text: `≈ fleet ${length}/${fleet.parts.length}` };
}

/** For example `1:05`. */
export function describeTime(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / MS_IN_SECOND));
  const rest = String(seconds % SECONDS_IN_MINUTE).padStart(DIGITS, '0');
  return `${Math.floor(seconds / SECONDS_IN_MINUTE)}:${rest}`;
}

function describeCount(count: number): string {
  return count < THOUSAND ? String(count) : `${(count / THOUSAND).toFixed(1)}k`;
}
