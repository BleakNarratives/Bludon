import { defineTool } from '@earendil-works/pi-coding-agent';
import { RECIPE_FILE } from '@udon/environment';
import { describeEnvironment } from '@udon/events';
import { Type } from 'typebox';

import { openOutputFile } from './output.ts';
import type { TryRecipe } from './try-recipe.ts';

const { Object: object, String: string } = Type;

export interface RecipeToolOptions {
  readonly tryRecipe: TryRecipe;
  /** Writes the recipe into the project. */
  readonly save: (text: string) => Promise<void>;
  /** Puts a long output where the agent can read it. */
  readonly saveOutput: ((content: Uint8Array) => Promise<string>) | undefined;
}

/** Lets the agent write the recipe of the project. A recipe that does not work never gets there. */
export function createRecipeTool({
  save,
  saveOutput,
  tryRecipe,
}: RecipeToolOptions): ReturnType<typeof defineTool> {
  return defineTool({
    description: `Proves a recipe for the sandbox of this project. It runs in a new empty sandbox with a copy of the project, then its programs start again, "prepare" runs a second time, and "check" runs. When all of it works, Udon saves the recipe in ${RECIPE_FILE}. Never write that file yourself. It can take many minutes.`,
    execute: async (...call) => {
      const [, { recipe }, signal] = call;
      const output = await openOutputFile(saveOutput);
      const tell = (text: string): void => {
        output.add(Buffer.from(`\n[Udon] ${text}\n`));
      };
      let result = 'The recipe does not work.';
      let isSaved = false;
      try {
        const isGood = await tryRecipe(
          recipe,
          {
            onNews: (news) => {
              // The output of the step is there already.
              tell(describeEnvironment({ ...news, reason: '', type: 'environment' }).trimEnd());
            },
            onOutput: output.add,
            onStage: tell,
          },
          signal,
        );
        if (isGood) {
          // A new proof takes minutes and does not help when only the file is missing.
          result = `The recipe works, but Udon could not write ${RECIPE_FILE}. Do not prove it again. Show the recipe to the developer.`;
          await save(recipe);
          isSaved = true;
          result = `The recipe works. It is in ${RECIPE_FILE} now.`;
        }
      } catch (error) {
        tell(error instanceof Error ? error.message : String(error));
      }
      tell(result);
      const text = await output.finish();
      if (!isSaved) {
        throw new Error(text);
      }
      return { content: [{ text, type: 'text' }], details: undefined };
    },
    label: 'Prove the recipe',
    name: 'prove_recipe',
    parameters: object({
      recipe: string({ description: `All of ${RECIPE_FILE}, as YAML` }),
    }),
  });
}
