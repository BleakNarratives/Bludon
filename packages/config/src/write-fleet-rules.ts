import { parseDocument } from 'yaml';

import { cutPart, LINE_WIDTH, writePart } from './file-part.ts';
import { parseProjectJobs } from './project.ts';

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
 * Puts the rules for fleets into the text of the file, and does not touch the rest. Rejects rules that Udon could not read again.
 */
export function writeFleetRules(before: string, rules: NewFleetRules): string {
  const names = new Set(rules.checks.map(({ name }) => name));
  if (names.size < rules.checks.length) {
    throw new Error('Two checks have the same name.');
  }
  const text = writePart(before, 'fleet', toFleet(rules));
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
  const part = cutPart(before, 'fleet');
  const fleet = parseDocument(part.text);
  const place = ['fleet', 'checks', name];
  if (fleet.hasIn(place)) {
    return undefined;
  }
  fleet.setIn(place, lookFor);
  const text = `${part.before}${fleet.toString({ lineWidth: LINE_WIDTH })}${part.after}`;
  parseProjectJobs(text);
  return text;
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
