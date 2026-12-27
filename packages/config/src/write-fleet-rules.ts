import { isMap, isNode, parseDocument, stringify } from 'yaml';

import { JOBS_FILE } from './jobs.ts';
import { parseProjectJobs } from './project.ts';

const LINE_WIDTH = 100;

/** What a project can say about fleets, in the form of the file. */
export interface NewFleetRules {
  readonly auto: boolean;
  readonly checks: readonly {
    readonly lookFor: string;
    readonly model?: string | undefined;
    readonly name: string;
  }[];
  readonly split: string;
}

/**
 * Puts the rules for fleets into the text of the file, and does not touch the rest. Bun reads YAML
 * too, but it does not say where something stands. Rejects rules that Udon could not read again.
 */
export function writeFleetRules(before: string, rules: NewFleetRules): string {
  const names = new Set(rules.checks.map(({ name }) => name));
  if (names.size < rules.checks.length) {
    throw new Error('Two checks have the same name.');
  }
  const { end, start } = findFleet(before);
  const head = before.slice(0, start);
  const text = [
    head === '' || head.endsWith('\n') ? head : `${head}\n`,
    stringify({ fleet: toFleet(rules) }, { lineWidth: LINE_WIDTH }),
    before.slice(end),
  ].join('');
  parseProjectJobs(text);
  return text;
}

/**
 * Adds one check to the rules, and keeps all others with their comments. Gives nothing when the
 * file has a check with this name.
 */
export function addFleetCheck(
  before: string,
  { lookFor, name }: { readonly lookFor: string; readonly name: string },
): string | undefined {
  const { end, start } = findFleet(before);
  const head = before.slice(0, start);
  const fleet = parseDocument(before.slice(start, end));
  const place = ['fleet', 'checks', name];
  if (fleet.hasIn(place)) {
    return undefined;
  }
  fleet.setIn(place, lookFor);
  const text = [
    head === '' || head.endsWith('\n') ? head : `${head}\n`,
    fleet.toString({ lineWidth: LINE_WIDTH }),
    before.slice(end),
  ].join('');
  parseProjectJobs(text);
  return text;
}

/** Where the rules stand now. It is the end of the text when there are none. */
function findFleet(text: string): { readonly end: number; readonly start: number } {
  const { contents, errors } = parseDocument(text);
  if (errors.length > 0 || (contents !== null && (!isMap(contents) || contents.flow === true))) {
    throw new Error(`Udon cannot change ${JOBS_FILE}, because it is no list of keys in YAML.`);
  }
  const fleet = contents?.items.find(({ key }) => isNode(key) && String(key) === 'fleet');
  const start = isNode(fleet?.key) ? fleet.key.range[0] : undefined;
  const end = isNode(fleet?.value) ? fleet.value.range[1] : undefined;
  return start === undefined || end === undefined
    ? { end: text.length, start: text.length }
    : { end: text.charAt(end) === '\n' ? end + 1 : end, start };
}

function toFleet({ auto, checks, split }: NewFleetRules): object {
  const all = new Map(
    checks.map(({ lookFor, model, name }) => [
      name,
      model === undefined ? lookFor : { 'look-for': lookFor, model },
    ]),
  );
  return { split, ...(all.size > 0 && { checks: all }), auto };
}
