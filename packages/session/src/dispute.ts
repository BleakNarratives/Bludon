import type { AgentSession, AgentSessionEvent } from '@earendil-works/pi-coding-agent';

import { readText } from './translate.ts';
import { readWatchJobs } from './watch-note.ts';

/**
 * Knows which watchers have an answer of the agent, when it has done nothing since. One more note
 * of the same watcher would only be a dispute then, and the developer decides it.
 */
export class Dispute {
  readonly #stop: () => void;
  readonly #read = new Set<string>();
  #answered: ReadonlySet<string> = new Set();

  public constructor(pi: AgentSession) {
    this.#stop = pi.subscribe((event) => {
      this.#follow(event);
    });
  }

  public hasAnswer(job: string): boolean {
    return this.#answered.has(job);
  }

  public reset(): void {
    this.#read.clear();
    this.#answered = new Set();
  }

  public close(): void {
    this.#stop();
  }

  #follow(event: AgentSessionEvent): void {
    if (event.type === 'tool_execution_start') {
      this.reset();
    }
    if (event.type !== 'message_end') {
      return;
    }
    const { message } = event;
    if (message.role === 'user') {
      for (const job of readWatchJobs(readText(message))) {
        this.#read.add(job);
      }
    }
    if (message.role === 'assistant' && message.stopReason === 'stop') {
      this.#answered = new Set(this.#read);
    }
  }
}
