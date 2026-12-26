import type { AgentSession, ExtensionFactory } from '@earendil-works/pi-coding-agent';
import { installCompaction } from 'pi-tuck';

/**
 * No request gets larger, also when the model could read more. A cut in the middle of the work is
 * expensive: the agent reads the same files again. So this is far away, and a break comes first.
 */
const MOST_TOKENS = 300_000;
/** Below this, a cut saves less than the agent can lose. */
const WORTH_TOKENS = 60_000;
/** After this time the provider has forgotten the conversation and reads all of it again. */
const FORGOTTEN_MS = 3_600_000;

/**
 * Cuts the old part of a long conversation without a model. All that was said stays in a shorter
 * form, and the agent can look up the rest with a tool.
 */
export const shortenLong: ExtensionFactory = async (pi) => {
  await installCompaction(
    {
      ...pi,
      registerTool: (tool) => {
        // Claude takes only tools that say that their input is an object. This one leaves it out.
        pi.registerTool({ ...tool, parameters: { ...tool.parameters, type: 'object' } });
      },
    },
    {
      activeInputTokens: ({ model }) => Math.min(MOST_TOKENS, model?.contextWindow ?? MOST_TOKENS),
    },
  );
};

/** After a long break the next request reads everything again, so a cut costs nothing then. */
export async function shortenAfterBreak(pi: AgentSession): Promise<void> {
  const last = pi.messages.findLast((message) => message.role === 'assistant');
  const isForgotten = last !== undefined && Date.now() - last.timestamp > FORGOTTEN_MS;
  if (!isForgotten || (pi.getContextUsage()?.tokens ?? 0) < WORTH_TOKENS) {
    return;
  }
  try {
    await pi.compact();
  } catch {
    // Nothing is short enough to cut, and the whole conversation works too.
  }
}
