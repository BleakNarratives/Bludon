import { listLooks } from './cares.ts';
import type { Care } from './cares.ts';
import { writePart } from './file-part.ts';
import { NEW_PROJECT_CONFIG } from './new-config.ts';
import { parsePersonal, planOwnCares } from './personal.ts';
import { parseProjectJobs } from './project.ts';

export { listLooks } from './cares.ts';
export type { Care } from './cares.ts';

/** Puts what the team cares about into the text of the project file. The rest stays as it is. */
export function writeTeamCares(before: string, cares: readonly Care[]): string {
  if (isSame(parseProjectJobs(before).cares, cares)) {
    return before;
  }
  const text = write(before === '' ? NEW_PROJECT_CONFIG : before, cares);
  parseProjectJobs(text);
  return text;
}

/** Puts what one developer cares about into the text of the personal file. */
export function writeOwnCares(before: string, cares: readonly Care[]): string {
  if (isSame(listLooks(parsePersonal(before).cares), cares)) {
    return before;
  }
  const text = write(before, cares);
  // A model with no such name would stop the agents that watch in each project.
  planOwnCares(parsePersonal(text));
  return text;
}

function isSame(before: readonly Care[], after: readonly Care[]): boolean {
  return Bun.deepEquals(before, after);
}

function write(before: string, cares: readonly Care[]): string {
  if (new Set(cares.map(({ name }) => name)).size < cares.length) {
    throw new Error('Two of them have the same name.');
  }
  const all = new Map(
    cares.map(({ lookFor, model, name }) => [
      name,
      model === undefined ? lookFor : { 'look-for': lookFor, model },
    ]),
  );
  return writePart(before, 'cares', all.size === 0 ? undefined : all);
}
