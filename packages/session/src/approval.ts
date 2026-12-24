import { listServerPorts, readRecipe } from '@udon/environment';
import type { JobRecord } from '@udon/workspace';

/** Shows a recipe to the developer. `signal` takes the question back. */
export type AskRecipe = (recipe: string, signal: AbortSignal) => Promise<boolean>;

/**
 * A recipe runs commands, so the developer allows it once for each project. After a no, the same
 * session does not ask again.
 */
export function createApproval(
  record: JobRecord,
  project: string,
  ask: AskRecipe | undefined,
): AskRecipe {
  let answer: Promise<boolean> | undefined;
  return async (recipe, signal) => {
    if (record.isTrusted(project)) {
      return true;
    }
    if (ask === undefined) {
      return false;
    }
    answer ??= ask(recipe, signal);
    const isAllowed = await answer;
    if (isAllowed) {
      record.trust(project, listServerPorts(readRecipe(recipe)));
    }
    return isAllowed;
  };
}
