import { defineTool } from '@earendil-works/pi-coding-agent';

import type { Hider } from './hide.ts';

type Tool = ReturnType<typeof defineTool>;

/**
 * Hides the secrets in what a tool answers, for example in the text of a file. The tool itself works
 * with the real text, or an edit would write the name into the file.
 */
export function hideResults(tool: Tool, hide: Hider['hide']): Tool {
  return defineTool({
    ...tool,
    execute: async (...call) => {
      try {
        const { content, details, ...rest } = await tool.execute(...call);
        return {
          ...rest,
          content: content.map((part) =>
            part.type === 'text' ? { text: hide(part.text), type: part.type } : part,
          ),
          details: hideIn(details, hide),
        };
      } catch (error) {
        throw new Error(hide(error instanceof Error ? error.message : String(error)), {
          cause: error,
        });
      }
    },
  });
}

/** The details have the difference of an edit. They go into the file of the conversation. */
function hideIn(details: unknown, hide: Hider['hide']): unknown {
  if (typeof details === 'string') {
    return hide(details);
  }
  if (Array.isArray(details)) {
    return details.map((one: unknown) => hideIn(one, hide));
  }
  return typeof details === 'object' && details !== null
    ? Object.fromEntries(Object.entries(details).map(([name, one]) => [name, hideIn(one, hide)]))
    : details;
}
