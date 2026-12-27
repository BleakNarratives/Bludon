import { defineTool } from '@earendil-works/pi-coding-agent';
import type { AgentSession } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import { z } from 'zod';

const { Array: array, Integer: integer, Object: object, Optional: optional, String: string } = Type;

export const FINDINGS_TOOL = 'verdict';
const MAX_CHARS = 2000;

// A verdict from before Udon counted the notes has none.
const found = z.object({ notes: z.int().default(0), problems: z.array(z.string()) });
const result = z.object({ details: found });

type Tool = ReturnType<typeof defineTool>;

/**
 * What an agent found that checks the work of others. It says so with a tool, because nobody can
 * read a yes or a no from free text without mistakes.
 */
export class Findings {
  public readonly tool: Tool;
  #last: readonly string[] | undefined;

  public constructor() {
    this.tool = defineTool({
      description:
        'Gives your verdict on the work that you check. Call it once, before your report. With problems, the work goes back to the agent that did it.',
      execute: async (...[, { notes = 0, problems }]) =>
        Promise.try(() => {
          const all = problems.map((one) => one.trim().slice(0, MAX_CHARS)).filter(Boolean);
          this.#last = all;
          return {
            content: [{ text: 'Saved. Write your report now.', type: 'text' as const }],
            details: { notes, problems: all },
          };
        }),
      label: 'Verdict',
      name: FINDINGS_TOOL,
      parameters: object({
        notes: optional(
          integer({
            description:
              'How many smaller things your report will name that somebody should look at, but that do not have to be fixed now. The developer sees this number.',
            minimum: 0,
          }),
        ),
        problems: array(string(), {
          description:
            'Each problem that must be fixed: where it is, what goes wrong, and what shows it. Empty when there is none.',
        }),
      }),
    });
  }

  /** The last verdict, once. Nothing when the agent gave none. */
  public take(): readonly string[] | undefined {
    const last = this.#last;
    this.#last = undefined;
    return last;
  }
}

/** Reads the verdict from the result of its tool. */
export function readFindings(value: unknown): z.infer<typeof found> | undefined {
  return result.safeParse(value).data?.details;
}

/** Only an agent that checks has the tool. */
export function allowVerdict(pi: AgentSession, isAllowed: boolean): void {
  const names = pi.getActiveToolNames();
  if (names.includes(FINDINGS_TOOL) !== isAllowed) {
    const others = names.filter((name) => name !== FINDINGS_TOOL);
    pi.setActiveToolsByName(isAllowed ? [...others, FINDINGS_TOOL] : others);
  }
}
