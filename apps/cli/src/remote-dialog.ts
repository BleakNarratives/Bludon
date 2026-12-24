import { confirm } from '@clack/prompts';

/** Asks in the lines of a terminal. A program cannot answer, so its answer is no. */
export function createRemoteDialog(): ((place: string) => Promise<boolean>) | undefined {
  return process.stdin.isTTY ? ask : undefined;
}

async function ask(place: string): Promise<boolean> {
  process.stdout.write(
    [
      '',
      `The agent will work on another computer: ${place}. These go there:`,
      '  the files of this project and its last 100 commits',
      '  the secrets of its recipe, when you allow them',
      'With a recipe, a copy of the machine stays there for 30 days, and the project is in it.',
      'Files that git ignores stay here. It can cost money. Udon asks this once for each project.',
      '',
      '',
    ].join('\n'),
  );
  const answer = await confirm({ initialValue: false, message: `Send this project to ${place}?` });
  return answer === true;
}
