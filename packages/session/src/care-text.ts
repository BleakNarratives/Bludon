import { JOBS_FILE } from '@udon/config';
import type { Care } from '@udon/config';

import { dropNotices } from './drop-notices.ts';
import { createWrapper } from './wrapper.ts';

const START = /^\[Udon care (?<id>[\da-f-]+)\]\n/u;

/** What the team cares about, and what this developer does. */
export interface Cares {
  readonly personal: readonly Care[];
  readonly team: readonly Care[];
}

const TASK = `The developer says what matters to them in the work of agents. Other agents, the watchers, read all that you and the writers of a fleet do, and they look for this. They are small and cheap models. You turn the words of the developer into a list that such a model can judge. Decide nothing without the developer, because the list also watches you.

1. Look at the project first, so that you ask nothing that the files answer: its folders, its AGENTS.md, its lint and test commands, and the code that the words are about. Change no file.
2. Propose the whole new list in your answer, in the language of the developer, with short lines:
   - 2 to 8 points, and fewer when fewer say it all. Each one is one narrow thing in one or two sentences that a weak model can judge from the code, the commands and the words of an agent, without opening a file. Name the real tables, helpers and folders of this project. "Good quality" is no point. "A price is always in cents, through src/money.ts" is one.
   - For each point, what goes wrong without it.
   - For each point, who has it: the team, when it is about this project, or only this developer, when it is about their taste. A point of the developer counts in all of their projects, so it names nothing of this one.
   - What a command can measure is no point, because a command is free and never wrong. Name the lint rule or the test for it, and offer to set it up. Say so too when the project has it already.
   - Keep the points of now that the developer did not speak about. Say which ones you change or leave out, and why.
3. Ask at most 2 short questions, only when the answer changes the list. Then stop and wait for the answer.
4. When the developer agrees, call save_cares with the whole list. Udon shows it to them and writes it after their yes. Never write these files yourself.`;

/** What the agent gets before the words of the developer. */
export function writeCareHead({ personal, team }: Cares): string {
  const id = Bun.randomUUIDv7();
  const wrap = createWrapper();
  const parts = [
    wrap('points_of_the_team', describe(team)),
    wrap('points_of_the_developer', describe(personal)),
    `The points of the team are in ${JOBS_FILE}, and those of the developer are on their computer.`,
    writeMark(id),
  ];
  return `${writeStart(id)}\n\n${parts.join('\n\n')}`;
}

/** What the developer wrote. Nothing for any other message. */
export function readCareMessage(message: string): string | undefined {
  const text = dropNotices(message);
  const { id } = START.exec(text)?.groups ?? {};
  const mark = id === undefined ? '' : writeMark(id);
  // A message that Udon did not write must not hide a part of its text.
  if (id === undefined || !text.startsWith(writeStart(id)) || !text.includes(mark)) {
    return undefined;
  }
  return `/care ${text.slice(text.indexOf(mark) + mark.length)}`;
}

function describe(cares: readonly Care[]): string {
  return cares.length === 0
    ? 'None yet.'
    : cares
        .map(({ lookFor, model, name }) => {
          const suffix = model === undefined ? '' : ` (model: ${model})`;
          return `- ${name}${suffix}: ${lookFor}`;
        })
        .join('\n');
}

function writeStart(id: string): string {
  return `[Udon care ${id}]\n${TASK}`;
}

function writeMark(id: string): string {
  return `[Udon care ${id}] The developer says:\n\n`;
}
