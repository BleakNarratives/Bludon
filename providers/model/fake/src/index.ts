import type { AssistantMessage, Message, Provider } from '@earendil-works/pi-ai';
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxText,
  fauxThinking,
  fauxToolCall,
} from '@earendil-works/pi-ai/providers/faux';
import type { ModelProvider } from '@udon/provider-api';
import { z } from 'zod';

import { addCost, COST } from './cost.ts';
import { accounts, refuse, refuseStep, tellWeek } from './limit.ts';
import { createWatcher, watchStep } from './watcher.ts';
import { createWriters } from './writers.ts';

const call = z.strictObject({ args: z.record(z.string(), z.json()), tool: z.string() });

/** The provider says that so many percent of the week are used. */
const week = z.number().optional();

const answerStep = z.union([
  /** `tokensPerSecond` makes all answers slow, so a test can do something in the middle. */
  z.strictObject({
    text: z.string(),
    thinking: z.string().optional(),
    tokensPerSecond: z.number().optional(),
    week,
  }),
  /** Answers with the instructions, or with every message or tool result so far, so a test sees what reached the model. */
  z.strictObject({ repeat: z.enum(['account', 'messages', 'results', 'system']) }),
  z.strictObject({
    /** More calls in the same answer. */
    also: z.array(call).optional(),
    args: z.record(z.string(), z.json()),
    thinking: z.string().optional(),
    tokensPerSecond: z.number().optional(),
    tool: z.string(),
    week,
  }),
]);

/** The answers of the model, in order. Text ends the turn, a tool call does not. */
const script = z.array(
  z.union([
    answerStep,
    /** What a second agent does, which makes no decisions. Each one starts with the first of these. */
    z.strictObject({ second: answerStep }),
    /** What the small model says. It has its own order, and is not a part of the conversation. */
    z.strictObject({ small: z.string() }),
    /** What the model says beside the conversation, where it has no tools. It has its own order too. */
    z.strictObject({ aside: z.string() }),
    watchStep,
    /** What the agent does that writes this part of a fleet. Each part has its own order. */
    z.strictObject({ does: answerStep, part: z.string() }),
    refuseStep,
  ]),
);

export type FakeStep = z.input<typeof script>[number];

/** Gives answers that are written in advance, so a test needs no login, no network and no money. */
export const fakeModel: ModelProvider = {
  accounts,
  load: async () => {
    const file = Bun.env['UDON_FAKE_SCRIPT'];
    if (file === undefined) {
      throw new Error(
        'The fake model needs UDON_FAKE_SCRIPT, the path of a JSON file with its answers.',
      );
    }
    const steps = script.parse(await Bun.file(file).json());
    const slow = steps.find((step) => 'text' in step && step.tokensPerSecond !== undefined);
    const faux = fauxProvider({
      models: [{ id: 'scripted' }, { id: 'other' }, { cost: COST, id: 'costly' }],
      provider: 'fake',
      ...(slow !== undefined && 'text' in slow && { tokensPerSecond: slow.tokensPerSecond ?? 0 }),
    });
    const small = fauxProvider({ models: [{ id: 'scripted-mini' }], provider: 'fake' });
    const aside = fauxProvider({ models: [{ id: 'scripted' }], provider: 'fake' });
    const second = fauxProvider({ models: [{ id: 'scripted' }], provider: 'fake' });
    faux.setResponses(
      steps.flatMap((step) =>
        'small' in step || 'aside' in step || 'second' in step || 'watch' in step || 'part' in step
          ? []
          : ['refuses' in step ? refuse(step) : tellWeek(step, answer)],
      ),
    );
    second.setResponses(
      steps
        .filter((step) => 'second' in step)
        .map((step) => (context) => answer(step.second, context.messages)),
    );
    small.setResponses(steps.flatMap((step) => ('small' in step ? [say(step.small)] : [])));
    aside.setResponses(steps.flatMap((step) => ('aside' in step ? [say(step.aside)] : [])));
    const others = createOthers(steps);
    return {
      factories: [
        (pi) => {
          pi.registerProvider({
            ...faux.provider,
            getModels: () => [...faux.models, ...small.models],
            streamSimple: addCost((model, context, options) => {
              const question = repeat(context.messages, 'messages');
              const other = others(question);
              if (other !== undefined) {
                return other.streamSimple(model, context, options);
              }
              const tools = context.messages.flatMap((message) =>
                message.role === 'system' ? (message.toolsAdded ?? []) : [],
              );
              const agent = tools.some(({ name }) => name === 'decision') ? faux : second;
              const main = tools.length === 0 ? aside : agent;
              const { provider } = model.id === 'scripted-mini' ? small : main;
              return provider.streamSimple(model, context, options);
            }),
          });
        },
      ],
      paths: [],
    };
  },
  name: 'fake',
  piName: 'fake',
  title: 'Fake',
};

/** The agents that a test tells apart by what they are asked. */
function createOthers(steps: z.infer<typeof script>): (question: string) => Provider | undefined {
  const watcher = createWatcher(steps);
  const writers = createWriters(
    steps.filter((step) => 'part' in step),
    answer,
  );
  return (question) => watcher(question) ?? writers(question);
}

function say(text: string): AssistantMessage {
  return fauxAssistantMessage(fauxText(text));
}

function answer(step: z.infer<typeof answerStep>, messages: readonly Message[]): AssistantMessage {
  const thoughts =
    'thinking' in step && step.thinking !== undefined ? [fauxThinking(step.thinking)] : [];
  if ('tool' in step) {
    const calls = [step, ...(step.also ?? [])].map(({ args, tool }) => fauxToolCall(tool, args));
    return fauxAssistantMessage([...thoughts, ...calls], { stopReason: 'toolUse' });
  }
  const text = 'text' in step ? step.text : repeat(messages, step.repeat);
  return fauxAssistantMessage([...thoughts, fauxText(text)]);
}

type Repeated = 'account' | 'messages' | 'results' | 'system';

function repeat(messages: readonly Message[], what: Repeated): string {
  if (what === 'account') {
    return `account ${accounts.current()}`;
  }
  const roles = { messages: 'user', results: 'toolResult', system: 'system' } as const;
  const chosen = messages.filter(({ role }) => role === roles[what]);
  return chosen.flatMap((message) => readTexts(message)).join('\n');
}

function readTexts(message: Message): readonly (string | null)[] {
  const { content } = message;
  const sections = message.role === 'system' ? Object.values(message.sections ?? {}) : [];
  return typeof content === 'string'
    ? [content, ...sections]
    : [
        ...content.map((part) => (part.type === 'text' ? part.text : `[${part.type}]`)),
        ...sections,
      ];
}
