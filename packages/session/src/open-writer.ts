import { SessionManager } from '@earendil-works/pi-coding-agent';
import type { AgentSession } from '@earendil-works/pi-coding-agent';
import type { Usage } from '@udon/events';

import type { WriterWork } from './agent-tools.ts';
import { readSpent } from './ask-model.ts';
import { createTools } from './commands.ts';
import { keepToFiles } from './own-files.ts';
import { openPi } from './pi.ts';

export interface WriterOptions extends WriterWork {
  /** `<provider>/<model>`. */
  readonly model: string;
}

/** Opens an agent that writes one part. It works where the session works, and only in its files. */
export async function openWriter(
  options: WriterOptions,
  files: readonly string[],
): Promise<AgentSession> {
  const { place, record, sessionId, ...rest } = options;
  const { folder } = place;
  // The recipe belongs to the whole project.
  const tools = createTools({ place: { ...place, tryRecipe: undefined }, record, sessionId });
  const { pi } = await openPi({
    ...rest,
    conversation: SessionManager.inMemory(folder),
    folder,
    onEvent: () => {
      // The lead tells the limits.
    },
    // The lead has thought already, and all wait for the slowest writer.
    thinking: 'low',
    tools: keepToFiles(tools, folder, files),
  });
  return pi;
}

/** With the questions of auto mode about its commands. */
export function readWriterUsage(pi: AgentSession): Usage {
  return readSpent(pi, []);
}
