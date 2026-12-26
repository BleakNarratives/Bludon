import path from 'node:path';

import { defineTool } from '@earendil-works/pi-coding-agent';

type Tool = ReturnType<typeof defineTool>;

/** Pi reads these as another place than a file of the project. */
const ELSEWHERE = /^(?:~|file:)/u;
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
            const target = readPath(input);
            if (ELSEWHERE.test(target) || !own.has(path.resolve(folder, target))) {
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

/** The field that the file tools use, and no other one. */
function readPath(input: unknown): string {
  const isCall = typeof input === 'object' && input !== null && 'path' in input;
  return isCall && typeof input.path === 'string' ? input.path : '';
}
