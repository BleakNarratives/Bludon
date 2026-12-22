import type { Api, Model } from "@earendil-works/pi-ai";
import type { AgentSession } from "@earendil-works/pi-coding-agent";
import { clean } from "@udon/events";

import { readText } from "./translate.ts";

const TIMEOUT_MS = 20_000;
/** The end of a text says best what comes next. */
const MAX_READ_CHARS = 4000;
/** A longer text is an explanation, not a message. */
const MAX_PROMPT_CHARS = 300;
const NOTHING = "NONE";

const SYSTEM_PROMPT = `A developer gives orders to a coding agent in a terminal. You predict what the developer types next. You are not the agent, and you do not talk to the developer.

Rules:
- Write only the text that the developer types: an order or an answer to the agent, under 12 words.
- Always write in the language of the developer's own message, and in the same tone.
- Choose the step that the agent offers, or the one that the work needs next. When the agent asks something, answer it.
- Never write what an agent would say: no offer, no question to the developer, no praise, no thanks.
- Respect what the developer refused.
- Write ${NOTHING} when no next step is clear, for example after small talk or when all is finished.

Put the text in a tag, and write nothing else. Examples of good predictions:
<next>run the tests</next>
<next>commit this</next>
<next>yes, do the second one</next>
<next>evet, onu da düzelt</next>
<next>${NOTHING}</next>`;
const QUESTION =
  "What does the developer type next, in the language of the developer? Answer with <next>…</next> only.";
/** A small model can think aloud before its answer. */
const ANSWER = /<next>(?<prompt>[^<]*)<\/next>/u;

/** Small models have one of these words in their name. */
const SMALL = /(?:^|-)(?:flash|haiku|luna|mini|nano)(?:-|$)/u;
/** Other ways to run the same model. They wait longer, or not every account has them. */
const VARIANT = /batch|spot|flex|:/u;

interface Suggester {
  readonly suggest: () => Promise<string | undefined>;
  readonly stop: () => void;
}

/** Works on one suggestion at a time. */
export function createSuggester(pi: AgentSession): Suggester {
  let current = new AbortController();
  return {
    stop: () => {
      current.abort();
    },
    suggest: async () => {
      current.abort();
      current = new AbortController();
      return writeNextPrompt(pi, current.signal);
    },
  };
}

/** Writes the most logical next message of the developer. Gives nothing when it cannot tell. */
async function writeNextPrompt(pi: AgentSession, signal: AbortSignal): Promise<string | undefined> {
  const { modelRuntime: runtime } = pi;
  const model: Model<Api> | undefined = pi.model;
  const answer = pi.messages.findLast(({ role }) => role === "assistant");
  const request = pi.messages.findLast(({ role }) => role === "user");
  if (model === undefined || answer === undefined || request === undefined) {
    return undefined;
  }
  const content = [
    `<developer>\n${readEnd(readText(request))}\n</developer>`,
    `<agent>\n${readEnd(readText(answer))}\n</agent>`,
    QUESTION,
  ].join("\n\n");
  try {
    const guess = await runtime.completeSimple(
      chooseSmallModel(model, await runtime.getAvailable(model.provider)),
      { messages: [{ content, role: "user", timestamp: Date.now() }], systemPrompt: SYSTEM_PROMPT },
      // Without a cache, the Claude bridge keeps this call out of the conversation.
      {
        cacheRetention: "none",
        signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
      },
    );
    return guess.stopReason === "stop" ? readPrompt(readText(guess)) : undefined;
  } catch {
    // The developer only misses a suggestion.
    return undefined;
  }
}

/**
 * The cheapest small model of the same provider and the same maker, so the text goes to nobody new.
 * The model of the session does the job when there is none.
 */
function chooseSmallModel(own: Model<Api>, models: readonly Model<Api>[]): Model<Api> {
  const maker = readMaker(own);
  const [cheapest = own] = models
    .filter(
      (model) => readMaker(model) === maker && SMALL.test(model.id) && !VARIANT.test(model.id),
    )
    .toSorted((one, other) => one.cost.output - other.cost.output);
  return cheapest;
}

/** `claude` for `claude-opus-5-6`, and `openai/gpt` for `openai/gpt-6`. */
function readMaker({ id }: Model<Api>): string | undefined {
  return id.split("-", 1)[0];
}

function readEnd(text: string): string {
  return text.slice(-MAX_READ_CHARS);
}

function readPrompt(guess: string): string | undefined {
  const answer = ANSWER.exec(guess)?.groups?.["prompt"] ?? "";
  const prompt = clean(answer).replaceAll(/\s+/gu, " ").trim();
  const isUseful = prompt !== "" && prompt !== NOTHING && prompt.length <= MAX_PROMPT_CHARS;
  return isUseful ? prompt : undefined;
}
