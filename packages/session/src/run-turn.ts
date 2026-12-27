import type { ImageContent } from '@earendil-works/pi-ai';
import type { AgentSession } from '@earendil-works/pi-coding-agent';
import type { Outcome } from '@udon/events';

import { shortenAfterBreak } from './shorten.ts';

export interface TurnResult {
  readonly outcome: Outcome;
  readonly reason?: string | undefined;
}

/** Gives the agent a message and waits until it stops. */
export async function runTurn(
  pi: AgentSession,
  text: string,
  images: readonly ImageContent[] = [],
): Promise<TurnResult> {
  try {
    await shortenAfterBreak(pi);
    await pi.prompt(text, { expandPromptTemplates: false, images: [...images] });
  } catch (error) {
    return { outcome: 'failed', reason: error instanceof Error ? error.message : String(error) };
  }
  const answer = pi.messages.findLast((message) => message.role === 'assistant');
  switch (answer?.stopReason) {
    // A tool ended the turn.
    case 'toolUse':
    case 'stop': {
      return { outcome: 'done' };
    }
    case 'aborted': {
      return { outcome: 'aborted' };
    }
    default: {
      const reason = answer?.errorMessage ?? 'The model stopped before the end of its answer.';
      return { outcome: 'failed', reason };
    }
  }
}
