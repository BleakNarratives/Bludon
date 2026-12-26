import { defineTool } from '@earendil-works/pi-coding-agent';
import { quote } from '@udon/environment';
import { Type } from 'typebox';

import type { Workplace } from './workplace.ts';

const { Array: array, Number: number, Object: object, Optional: optional, String: string } = Type;

const TIMEOUT_SECONDS = 30;
const MAX_FOUND = 80;
const MAX_FILES = 400;
const MAX_LINES = 400;
const MAX_LINE_CHARS = 300;
/** The shell keeps more of a line, because half of a secret would not be found. */
const MAX_RAW_CHARS = 10_000;
/** A longer answer costs the context of the agent too much, and the Claude bridge puts it into a file. */
const MAX_CHARS = 60_000;
/** It works without a repository too, leaves out what git ignores, and runs no program of the project. */
const GREP = 'git grep --no-index --exclude-standard -I';
/** Git reads such a path as a rule of its own, or it leads out of the project. */
const ELSEWHERE = /^[/~:\\]|(?:^|[/\\])\.\.(?:[/\\]|$)/u;

const FIND = object({
  files: optional(string({ description: 'Only in these files, for example src/*.ts' })),
  pattern: string({ description: 'An extended regular expression' }),
});
const READ = object({
  file: string(),
  from: optional(number({ description: 'The first line' })),
  to: optional(number({ description: `The last line, at most ${MAX_LINES} further` })),
});

/** A tool for an agent that only reads. It has no shell, so a text in a file cannot make it run something. */
export function createSearchTool(
  place: Workplace,
  maxChars = MAX_CHARS,
): ReturnType<typeof defineTool> {
  return defineTool({
    description: `Looks into the files of the project, for many things in one call. "find" searches the text of all files, "list" names files, "read" shows lines with their numbers. One answer has at most ${maxChars} characters, and the rest is cut, so name the lines that you need and no whole files.`,
    execute: async (...call) => {
      const [, { find = [], list = [], read = [] }, signal] = call;
      const commands = [
        ...find.map(({ files, pattern }) => writeFind(pattern, files)),
        ...list.map((files) => writeList(files)),
        ...read.map(({ file, from = 1, to = Infinity }) => writeRead(file, from, to)),
      ];
      const text = cut(await runScript(place, commands.join('\n'), signal), maxChars);
      return { content: [{ text, type: 'text' }], details: undefined };
    },
    label: 'Search',
    name: 'search',
    parameters: object({
      find: optional(array(FIND)),
      list: optional(array(string({ description: 'For example src/*.test.ts' }))),
      read: optional(array(READ)),
    }),
  });
}

/** The names of all text files, so that a reader need not look for them. */
export async function listProject(place: Workplace, signal?: AbortSignal): Promise<string> {
  return cut(await runScript(place, writeList('*'), signal), MAX_CHARS);
}

function writeFind(pattern: string, files = '*'): string {
  return `${writeHead(`find ${pattern} in ${files}`)}
${GREP} -nE -e ${quote(pattern)} -- ${toPath(files)} 2>&1 | cut -c 1-${MAX_RAW_CHARS} | head -n ${MAX_FOUND}`;
}

function writeList(files: string): string {
  return `${writeHead(`list ${files}`)}
${GREP} -l -e '' -- ${toPath(files)} | head -n ${MAX_FILES}`;
}

/** A link in the project can lead to a private file of the developer. */
function writeRead(file: string, from: number, to: number): string {
  const first = Math.max(1, Math.trunc(from) || 1);
  const last = Math.min(Math.trunc(to), first + MAX_LINES);
  return `${writeHead(`read ${file}`)}
file=$(realpath ${toPath(file)}) && case "$file" in
  "$(pwd -P)"/*) awk 'NR > ${last} { print "[There is more.]"; exit } NR >= ${first} { print NR ": " substr($0, 1, ${MAX_RAW_CHARS}) }' "$file" ;;
  *) echo "This file is not in the project." ;;
esac 2>&1`;
}

function writeHead(text: string): string {
  return `printf '\\n== %s\\n' ${quote(text)}`;
}

function toPath(text: string): string {
  if (ELSEWHERE.test(text)) {
    throw new Error(`${text} is not in the project. Name files from the folder of the project.`);
  }
  return quote(`./${text}`);
}

async function runScript(
  { env, folder, hide, runner }: Workplace,
  command: string,
  signal?: AbortSignal,
): Promise<string> {
  const chunks: Buffer[] = [];
  await runner.run({
    command: `${command}\nexit 0`,
    cwd: folder,
    env,
    onOutput: (chunk) => {
      chunks.push(chunk);
    },
    onReady: () => {
      // It ends in a moment, so nobody has to find it after a restart.
    },
    signal,
    timeoutSeconds: TIMEOUT_SECONDS,
  });
  const text = Buffer.concat(chunks).toString().trim();
  return (hide?.(text) ?? text)
    .split('\n')
    .map((line) => line.slice(0, MAX_LINE_CHARS))
    .join('\n');
}

function cut(text: string, maxChars: number): string {
  return text.length > maxChars
    ? `${text.slice(0, maxChars)}\n[The rest is left out. Ask for less.]`
    : text;
}
