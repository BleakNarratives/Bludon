import path from 'node:path';

import { findStartKey, readRecipe, RECIPE_FILE } from '@udon/environment';
import type { StateName } from '@udon/provider-api';

/** Names the saved state that fits to the recipe in this folder. Gives nothing without a good recipe. */
export async function nameState(project: string, folder: string): Promise<StateName | undefined> {
  const file = Bun.file(path.join(folder, RECIPE_FILE));
  if (!(await file.exists())) {
    return undefined;
  }
  try {
    return { key: findStartKey(readRecipe(await file.text())), project };
  } catch {
    // The sandbox starts empty, and the first command says what is wrong with the recipe.
    return undefined;
  }
}
