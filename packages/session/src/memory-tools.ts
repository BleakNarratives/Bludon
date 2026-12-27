import { defineTool } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';

import { Memories } from './memories.ts';

export type { MemoryMode } from './memories.ts';

const { Literal: literal, Object: object, Optional: optional, String: string, Union: union } = Type;

const MAX = { details: 600, fact: 300 } as const;
const NAME = '2 to 5 words in small letters with "-", for example tests-need-docker';

type Tool = ReturnType<typeof defineTool>;

export interface OpenedMemories {
  /** What stays for later sessions. */
  readonly memories: Memories;
  readonly tools: readonly Tool[];
}

export function openMemories(options: ConstructorParameters<typeof Memories>[0]): OpenedMemories {
  const memories = new Memories(options);
  return { memories, tools: options.mode === 'none' ? [] : createMemoryTools(memories) };
}

/** Lets the agent keep something for later sessions, and look up what an earlier one kept. */
function createMemoryTools(memories: Memories): readonly Tool[] {
  const remember = defineTool({
    description: `Keeps one thing for all later sessions. Call it when the developer asks you to remember something, corrects how you work, or decides something with a reason that the files do not show. One call for each thing. The same name again replaces the old text.
Not a memory: what the files, git or AGENTS.md say, what only matters for this task, and any key or password. Nothing about a person goes into the scope project.`,
    execute: async (...call) => {
      const [, { details = '', ...memory }] = call;
      const text = await memories.remember({ ...memory, details });
      return { content: [{ text, type: 'text' }], details: undefined };
    },
    // Two calls for one name come after each other.
    executionMode: 'sequential',
    label: 'Remember',
    name: 'remember',
    parameters: object({
      details: optional(
        string({
          description:
            'Only what the fact cannot say, in Markdown. Usually left out, and Udon asks the developer first',
          maxLength: MAX.details,
        }),
      ),
      fact: string({
        description:
          'The fact itself in one sentence, with its reason. When the developer said it, copy their whole sentence exactly, in their language: Udon then saves it at once, and else it asks them first. Empty to forget the memory',
        maxLength: MAX.fact,
      }),
      name: string({ description: NAME }),
      scope: union([literal('project'), literal('personal')], {
        description:
          'project: about this project. personal: about the developer, for every project',
      }),
    }),
  });
  const recall = defineTool({
    description: 'Gives the whole text of a memory, with its details.',
    execute: async (...call) => {
      const [, { name }] = call;
      const text = await memories.recall(name);
      return {
        content: [{ text: text === '' ? 'There is no such memory.' : text, type: 'text' }],
        details: undefined,
      };
    },
    label: 'Recall',
    name: 'recall',
    parameters: object({ name: string({ description: 'The name from the list' }) }),
  });
  return [remember, recall];
}
