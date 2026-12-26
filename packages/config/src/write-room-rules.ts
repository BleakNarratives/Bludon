import { isMap, isNode, parseDocument, stringify } from 'yaml';

import { JOBS_FILE } from './jobs.ts';
import { parseProjectJobs } from './project.ts';

const LINE_WIDTH = 100;

/** What a project can say about rooms, in the form of the file. */
export interface NewRoomRules {
  readonly auto: boolean;
  readonly checks: readonly {
    readonly lookFor: string;
    readonly model?: string | undefined;
    readonly name: string;
  }[];
  readonly split: string;
}

/**
 * Puts the rules for rooms into the text of the file, and does not touch the rest. Bun reads YAML
 * too, but it does not say where something stands. Rejects rules that Udon could not read again.
 */
export function writeRoomRules(before: string, rules: NewRoomRules): string {
  const names = new Set(rules.checks.map(({ name }) => name));
  if (names.size < rules.checks.length) {
    throw new Error('Two checks have the same name.');
  }
  const { end, start } = findRoom(before);
  const head = before.slice(0, start);
  const text = [
    head === '' || head.endsWith('\n') ? head : `${head}\n`,
    stringify({ room: toRoom(rules) }, { lineWidth: LINE_WIDTH }),
    before.slice(end),
  ].join('');
  parseProjectJobs(text);
  return text;
}

/**
 * Adds one check to the rules, and keeps all others with their comments. Gives nothing when the
 * file has a check with this name.
 */
export function addRoomCheck(
  before: string,
  { lookFor, name }: { readonly lookFor: string; readonly name: string },
): string | undefined {
  const { end, start } = findRoom(before);
  const head = before.slice(0, start);
  const room = parseDocument(before.slice(start, end));
  const place = ['room', 'checks', name];
  if (room.hasIn(place)) {
    return undefined;
  }
  room.setIn(place, lookFor);
  const text = [
    head === '' || head.endsWith('\n') ? head : `${head}\n`,
    room.toString({ lineWidth: LINE_WIDTH }),
    before.slice(end),
  ].join('');
  parseProjectJobs(text);
  return text;
}

/** Where the rules stand now. It is the end of the text when there are none. */
function findRoom(text: string): { readonly end: number; readonly start: number } {
  const { contents, errors } = parseDocument(text);
  if (errors.length > 0 || (contents !== null && (!isMap(contents) || contents.flow === true))) {
    throw new Error(`Udon cannot change ${JOBS_FILE}, because it is no list of keys in YAML.`);
  }
  const room = contents?.items.find(({ key }) => isNode(key) && String(key) === 'room');
  const start = isNode(room?.key) ? room.key.range[0] : undefined;
  const end = isNode(room?.value) ? room.value.range[1] : undefined;
  return start === undefined || end === undefined
    ? { end: text.length, start: text.length }
    : { end: text.charAt(end) === '\n' ? end + 1 : end, start };
}

function toRoom({ auto, checks, split }: NewRoomRules): object {
  const all = new Map(
    checks.map(({ lookFor, model, name }) => [
      name,
      model === undefined ? lookFor : { 'look-for': lookFor, model },
    ]),
  );
  return { split, ...(all.size > 0 && { checks: all }), auto };
}
