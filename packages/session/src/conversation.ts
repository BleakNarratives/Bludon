import type { AgentSession, SessionManager } from '@earendil-works/pi-coding-agent';

import { readJobMessage } from './flow-text.ts';
import { readText } from './translate.ts';

type Messages = AgentSession['messages'];

/** All that was said. The agents of a flow have a branch of their own in the same conversation. */
export function readMessages(conversation: SessionManager): Messages {
  const all = readAll(conversation.getEntries());
  if (!all.some((message) => readJob(message) !== undefined)) {
    const branch = conversation.getBranch();
    // The agent knows only a short form of the part that was cut. The developer still sees all of it.
    return branch.some(({ type }) => type === 'compaction')
      ? dropFailed(readAll(branch))
      : conversation.buildSessionContext().messages;
  }
  return dropFailed(all);
}

/** Pi keeps the failed answers that it asked for again. */
function dropFailed(messages: Messages): Messages {
  return messages.filter(
    (message) => message.role !== 'assistant' || message.stopReason !== 'error',
  );
}

/** The agent of this job can go on here, because its conversation is the open one. */
export function isInJob({ sessionManager }: AgentSession, name: string, request: string): boolean {
  return readAll(sessionManager.getBranch()).some((message) => {
    const job = readJob(message);
    return job?.job === name && job.request === request;
  });
}

/** Marks where the conversation is now, to go back later. Null when nobody has said anything. */
export function markPlace({ messages, sessionManager }: AgentSession): string | null {
  // Pi opens a message at the place before it, so the mark is an entry of its own.
  return messages.length === 0 ? null : sessionManager.appendCustomEntry('udon-place');
}

/** Goes back to a place in the conversation. With null, the agent knows nothing of it. */
export async function goTo(pi: AgentSession, place: string | null): Promise<void> {
  const target = place ?? findStart(pi.sessionManager);
  if (target === undefined) {
    return;
  }
  const { cancelled } = await pi.navigateTree(target);
  if (cancelled) {
    throw new Error('Pi did not open another part of the conversation.');
  }
}

/** Pi opens the place before a message when somebody goes to it. */
function findStart(conversation: SessionManager): string | undefined {
  return conversation
    .getEntries()
    .find(
      (entry) =>
        entry.type === 'custom_message' ||
        (entry.type === 'message' && entry.message.role === 'user'),
    )?.id;
}

function readAll(entries: ReturnType<SessionManager['getEntries']>): Messages {
  return entries.flatMap((entry) => (entry.type === 'message' ? [entry.message] : []));
}

function readJob(message: Messages[number]): ReturnType<typeof readJobMessage> {
  return message.role === 'user' ? readJobMessage(readText(message)) : undefined;
}
