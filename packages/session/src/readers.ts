import { defineTool, SessionManager } from '@earendil-works/pi-coding-agent';
import type { AgentSession } from '@earendil-works/pi-coding-agent';
import type { Usage } from '@udon/events';
import { Type } from 'typebox';

import type { WriterWork } from './agent-tools.ts';
import { createTools } from './commands.ts';
import { closePi, openPi } from './pi.ts';
import { runTurn } from './run-turn.ts';
import { findSmallModel } from './small-model.ts';
import { readText, toUsage } from './translate.ts';

const { Array: array, Object: object, String: string } = Type;

const MAX_QUESTIONS = 6;
/** The answers stay in the conversation of an expensive model, so they are short. */
const MAX_ANSWER_CHARS = 6000;
/** Without this, the agent reads the same files again. */
const TRUST =
  '[The readers saw these files, and their answers are enough for a plan. Call look again for what is missing. Read a file yourself only when you change it now, or when two answers do not fit together.]';
/** A reader changes nothing, so it does not get the other tools. */
const READING: ReadonlySet<string> = new Set(['bash', 'read']);

/** Lets the agent of a session ask cheap agents about the project, all at the same moment. */
export class Readers {
  public readonly tool: ReturnType<typeof defineTool>;
  readonly #options: WriterWork;
  readonly #spent: Usage[] = [];
  #pi: AgentSession | undefined;

  public constructor(options: WriterWork) {
    this.#options = options;
    this.tool = defineTool({
      description: `Asks cheap and fast agents about this project. Each question gets an agent of its own, and all work at the same moment. They read the files and give back short answers with the file and the line, so your own context stays small. Use it before you plan or change something in code that you do not know, when you would have to read more than about three files. Put all questions into one call, also those for places that you only want to be sure about. Do not read the same files again after it: ask once more when something is missing. Read a file yourself when you will change it now.`,
      execute: async (...call) => {
        const [, { questions }, signal] = call;
        const answers = await Promise.all(
          questions.map(async (question) => this.#ask(question, signal)),
        );
        const text = questions
          .map((question, index) => `## ${question}\n${answers[index] ?? ''}`)
          .join('\n\n');
        return { content: [{ text: `${text}\n\n${TRUST}`, type: 'text' }], details: undefined };
      },
      label: 'Look',
      name: 'look',
      parameters: object({
        questions: array(
          string({
            description:
              'One question that a reader can answer alone. It knows nothing of the conversation, so name what it needs',
          }),
          { maxItems: MAX_QUESTIONS, minItems: 1 },
        ),
      }),
    });
  }

  /** What the readers used. The session of the agent does not know it. */
  public get usage(): readonly Usage[] {
    return this.#spent;
  }

  /** The readers use a small model of the provider of this session. */
  public connect(pi: AgentSession): void {
    this.#pi = pi;
  }

  /** One reader that fails must not take the answers of the others away. */
  async #ask(question: string, signal: AbortSignal | undefined): Promise<string> {
    try {
      const pi = await this.#open();
      try {
        return await askReader(pi, question, signal);
      } finally {
        this.#spent.push(toUsage(pi.getSessionStats()));
        await closePi(pi);
      }
    } catch (error) {
      signal?.throwIfAborted();
      return `No answer: ${error instanceof Error ? error.message : String(error)}`;
    }
  }

  async #open(): Promise<AgentSession> {
    const small = this.#pi && (await findSmallModel(this.#pi));
    if (small === undefined) {
      throw new Error('No model is connected.');
    }
    const { place, record, sessionId, ...rest } = this.#options;
    const provider = rest.providers.find(({ piName }) => piName === small.provider);
    const { pi } = await openPi({
      ...rest,
      conversation: SessionManager.inMemory(place.folder),
      folder: place.folder,
      model: `${provider?.name ?? small.provider}/${small.id}`,
      onEvent: () => {
        // The agent of the session tells the limits.
      },
      thinking: 'low',
      tools: createTools({ place, record, sessionId }).filter(({ name }) => READING.has(name)),
    });
    // Pi has file tools of its own.
    pi.setActiveToolsByName([...READING]);
    return pi;
  }
}

async function askReader(
  pi: AgentSession,
  question: string,
  signal: AbortSignal | undefined,
): Promise<string> {
  const stop = (): void => {
    void pi.abort();
  };
  signal?.addEventListener('abort', stop);
  try {
    signal?.throwIfAborted();
    const { outcome, reason } = await runTurn(pi, writeQuestion(question));
    signal?.throwIfAborted();
    if (outcome !== 'done') {
      throw new Error(reason ?? 'The reader stopped.');
    }
    const last = pi.messages.findLast(({ role }) => role === 'assistant');
    const answer = last === undefined ? '' : readText(last).trim();
    return answer.length > MAX_ANSWER_CHARS
      ? `${answer.slice(0, MAX_ANSWER_CHARS)}\n[The rest is left out.]`
      : answer;
  } finally {
    signal?.removeEventListener('abort', stop);
  }
}

function writeQuestion(question: string): string {
  return `You look up "${question}"

Another agent plans work in this project and needs the answer. It reads only your last message, and does not see the files.

- Search first, then read only the parts that matter. Ask for several files in one step.
- Change nothing: no file, no commit, no installation. Start no server and run no tests.
- Answer in at most 50 short lines. Name the file and the line for each fact, for example src/lamp.ts:12. Copy the lines of code that matter word for word: signatures, types, and the few lines where a change would go. The other agent must not have to open the file.
- Say only what you saw in the files. When something is not there, say that, and where you looked. When you are not sure, say so.
- No introduction, no advice and no plan.`;
}
