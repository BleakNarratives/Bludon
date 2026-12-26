import path from 'node:path';

import { defineTool } from '@earendil-works/pi-coding-agent';

import { describeTarget } from './translate.ts';

type Tool = ReturnType<typeof defineTool>;

const WRITERS: ReadonlySet<string> = new Set(['edit', 'write']);

/** Many agents write in one folder, so each one can change only its own files with these tools. */
export function keepToFiles(
  tools: readonly Tool[],
  folder: string,
  files: readonly string[],
): readonly Tool[] {
  const own = new Set(files.map((file) => path.resolve(folder, file)));
  return tools.map((tool) =>
    WRITERS.has(tool.name)
      ? defineTool({
          ...tool,
          execute: async (id, input, ...rest) => {
            const target = describeTarget(input);
            if (!own.has(path.resolve(folder, target))) {
              throw new Error(
                `${target} belongs to another part. You can change only: ${files.join(', ')}. When your part needs a change there, stop with "QUESTION:".`,
              );
            }
            return tool.execute(id, input, ...rest);
          },
        })
      : tool,
  );
}
