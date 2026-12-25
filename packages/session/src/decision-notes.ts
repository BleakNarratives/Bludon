import { defineTool } from '@earendil-works/pi-coding-agent';
import { clean } from '@udon/events';
import { compareTexts } from '@udon/workspace';
import { Type } from 'typebox';
import type { TSchema } from 'typebox';

import type { Decisions } from './decisions.ts';
import { toPlainLine } from './work.ts';

const {
  Array: array,
  IsObject: isObject,
  Object: object,
  Optional: optional,
  String: string,
} = Type;

const TRIES = {
  description:
    'The ids of the decisions that this command shows to be right, such as ["D2"]. Only when it fails without them.',
  name: 'tries',
} as const;
const CARRIES_OUT = {
  description:
    'The ids of the decisions that this change carries out, such as ["D2"]. Leave it out when the change only follows the request.',
  name: 'decisions',
} as const;

export type Tool = ReturnType<typeof defineTool>;

/** Gives nothing when the file is not there. */
export type ReadProjectFile = (file: string) => Promise<string | undefined>;

/** Lets a change name the decisions that it carries out, and a command those that it shows. */
export function noteDecisions(tool: Tool, decisions: Decisions, readFile: ReadProjectFile): Tool {
  if (tool.name === 'bash') {
    return defineTool({
      ...tool,
      execute: async (id, input: unknown, ...rest) => {
        const { ids, own } = takeIds(input, TRIES.name);
        const result = await tool.execute(id, own, ...rest);
        decisions.noteTry(ids, readField(own, 'command'));
        return result;
      },
      parameters: addField(tool.parameters, TRIES),
    });
  }
  return tool.name === 'edit' || tool.name === 'write'
    ? noteChanges(tool, decisions, readFile)
    : tool;
}

function noteChanges(tool: Tool, decisions: Decisions, readFile: ReadProjectFile): Tool {
  return defineTool({
    ...tool,
    execute: async (id, input: unknown, ...rest) => {
      const { ids, own } = takeIds(input, CARRIES_OUT.name);
      const file = readField(own, 'path');
      const isWhole = tool.name === 'write';
      const old = isWhole ? await readOrNothing(file, readFile) : '';
      const result = await tool.execute(id, own, ...rest);
      const lines = isWhole
        ? compareTexts(old, await readOrNothing(file, readFile))
        : readDifference(result.details);
      const changed = lines.filter((line) => /^[+-]/u.test(line)).map((line) => clean(line));
      decisions.noteChange({ file, ids, lines: changed });
      return isWhole ? { ...result, details: { written: changed } } : result;
    },
    parameters: addField(tool.parameters, CARRIES_OUT),
  });
}

export async function readOrNothing(file: string, readFile: ReadProjectFile): Promise<string> {
  try {
    return (await readFile(file)) ?? '';
  } catch {
    // The path is a folder, or the agent invented it.
    return '';
  }
}

function addField(
  parameters: unknown,
  { description, name }: { readonly description: string; readonly name: string },
): TSchema {
  if (!isObject(parameters)) {
    throw new TypeError('This tool has no fields.');
  }
  const ids = optional(array(string(), { description }));
  return object({ ...parameters.properties, [name]: ids });
}

function takeIds(
  input: unknown,
  name: string,
): { readonly ids: readonly string[]; readonly own: object } {
  const fields = new Map<string, unknown>(Object.entries(input ?? {}));
  const ids = fields.get(name);
  fields.delete(name);
  return { ids: Array.isArray(ids) ? ids.map(String) : [], own: Object.fromEntries(fields) };
}

function readField(input: object, name: string): string {
  const value = new Map<string, unknown>(Object.entries(input)).get(name);
  return typeof value === 'string' ? toPlainLine(value) : '';
}

/** An edit tells what it changed. */
function readDifference(details: unknown): readonly string[] {
  return typeof details === 'object' && details !== null && 'diff' in details
    ? String(details.diff).split('\n')
    : [];
}
