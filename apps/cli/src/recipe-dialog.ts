import { confirm, isCancel, password } from '@clack/prompts';
import { clean } from '@udon/events';
import type { RecipeDialog } from '@udon/session';

const allow: RecipeDialog['allow'] = async ({ changes, recipe, secrets }, signal) => {
  const isChanged = changes !== undefined && changes.length > 0;
  const lines = [
    isChanged ? 'This changed in the recipe since your last yes:' : 'The recipe:',
    ...(isChanged ? changes : [recipe.trimEnd()]),
    '',
    'It asks for these secrets:',
    ...secrets.map(({ name, place }) => `  ${name}   ${place ?? 'you type it next'}`),
    '',
    'Every program in the container can read them and send them to the internet, so use test keys.',
  ];
  process.stdout.write(`\n${clean(lines.join('\n'))}\n\n`);
  const answer = await confirm({
    initialValue: false,
    message: 'Give the recipe your secrets?',
    signal,
  });
  return answer === true;
};

const askValue: RecipeDialog['askValue'] = async (name, signal) => {
  const answer = await password({
    message: `${name} (Udon keeps it in the keychain of this computer)`,
    signal,
  });
  return isCancel(answer) ? '' : answer;
};

/** Asks in the lines of a terminal. A program cannot answer, so it gets no dialog. */
export function createRecipeDialog(): RecipeDialog | undefined {
  return process.stdin.isTTY ? { allow, askValue } : undefined;
}
