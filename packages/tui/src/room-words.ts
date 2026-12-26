import { clean } from '@udon/events';
import type { Piece, Room, RoomCheck, RoomFinding, RoomPart } from '@udon/events';

import { describeLive, nameLive } from './actions.ts';
import { readCall } from './room-pieces.ts';
import { LEAD } from './room-watch.ts';
import type { RoomWatch } from './room-watch.ts';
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
  RoomPart['state'],
  { readonly role: Role; readonly sign: string; readonly word: string }
>;

const STAGES = {
  joins: 'looks at the parts together',
  plans: 'plans the parts',
  waits: 'waits for the others',
} as const satisfies Record<Room['stage'], string>;

/** One agent of a room, as the screen shows it. */
export interface RoomRow {
  readonly id: string;
  readonly name: string;
  readonly state: RoomPart['state'];
  readonly role: Role;
  readonly sign: string;
  /** What it does now, or how it ended. */
  readonly text: string;
  /** How long it has worked, and how much it wrote. */
  readonly hint: string;
}

export interface RoomSight {
  /** What the lead calls now. */
  readonly live: LiveCall | undefined;
  readonly now: number;
  readonly room: Room;
  readonly watch: RoomWatch;
}

/** The lead first, then the parts in the order of the plan, and then the checks. */
export function createRoomRows(sight: RoomSight): readonly RoomRow[] {
  const { room } = sight;
  return [
    createLead(sight),
    ...room.parts.map((part) => createRow(part, sight)),
    ...room.checks.map((check) => createCheckRow(check, room)),
  ];
}

/** No part has such a name. */
export function nameCheck({ name }: Pick<RoomCheck, 'name'>): string {
  return `check ${name}`;
}

const VERDICTS = {
  dropped: 'the lead did not agree',
  new: 'the lead has not read it yet',
  sent: 'the lead gave it to the writer',
} as const satisfies Record<RoomFinding['state'], string>;

/** What a check looks for, and all that it found. */
export function describeCheck(check: RoomCheck, { findings }: Room): readonly Piece[] {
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

function createCheckRow(check: RoomCheck, { endedAt, findings, parts }: Room): RoomRow {
  const { lookFor, name, problem } = check;
  const own = findings.filter((finding) => finding.check === name);
  const count = (state: RoomFinding['state'], word: string): readonly string[] => {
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

function createLead({ live, now, room }: RoomSight): RoomRow {
  const { endedAt, stage, startedAt } = room;
  const state = readLeadState(room);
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

function readLeadState({ endedAt, parts }: Room): RoomPart['state'] {
  if (endedAt === null) {
    return 'works';
  }
  return parts.every(({ state }) => state === 'done') ? 'done' : 'stopped';
}

function createRow(part: RoomPart, { now, watch }: RoomSight): RoomRow {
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
export function countParts({ parts }: Room): string {
  const count = (states: readonly RoomPart['state'][], word: string): readonly string[] => {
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
export function nameRoom(
  room: Room | undefined,
): { readonly role: Role; readonly text: string } | undefined {
  if (room?.endedAt !== null) {
    return undefined;
  }
  const { length } = room.parts.filter(({ state }) => state === 'done');
  return { role: 'works', text: `≈ room ${length}/${room.parts.length}` };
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
