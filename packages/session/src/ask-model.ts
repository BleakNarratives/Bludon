import type { Api, Model } from '@earendil-works/pi-ai';
import type { AgentSession } from '@earendil-works/pi-coding-agent';

import { readText } from './translate.ts';

export interface ModelQuestion {
  readonly systemPrompt: string;
  readonly content: string;
  readonly signal: AbortSignal;
  readonly timeoutMs: number;
}

/**
 * Asks a model something about the session. The conversation does not get it.
 * Gives nothing after a failure, because the developer can work without this answer.
 */
export async function askModel(
  { modelRuntime }: AgentSession,
  model: Model<Api>,
  { content, signal, systemPrompt, timeoutMs }: ModelQuestion,
): Promise<string | undefined> {
  try {
    const answer = await modelRuntime.completeSimple(
      model,
      { messages: [{ content, role: 'user', timestamp: Date.now() }], systemPrompt },
      // Without a cache, the Claude bridge keeps this call out of the conversation.
      {
        cacheRetention: 'none',
        signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
      },
    );
    return answer.stopReason === 'stop' ? readText(answer) : undefined;
  } catch {
    return undefined;
  }
}
