import type { AssistantMessage, Message, Provider } from '@earendil-works/pi-ai';
import { fauxProvider } from '@earendil-works/pi-ai/providers/faux';

/** What the agent does that writes this part of a fleet, or that looks up this question. Each has its own order. */
export interface PartStep<Step> {
  readonly does: Step;
  readonly part: string;
}

/** Gives the next answer of a writer. Gives nothing when somebody else asks the model. */
export function createWriters<Step extends object>(
  steps: readonly PartStep<Step>[],
  answer: (step: Step, messages: readonly Message[]) => AssistantMessage,
): (question: string) => Provider | undefined {
  const waiting = [...steps];
  return (question) => {
    const name = /^You (?:write the part|look up) "(?<name>[^"]+)"/u.exec(question)?.groups?.[
      'name'
    ];
    if (name === undefined) {
      return;
    }
    const index = waiting.findIndex(({ part }) => part === name);
    const [found] = index === -1 ? [] : waiting.splice(index, 1);
    const { provider, setResponses } = fauxProvider({
      models: [{ id: 'scripted-mini' }],
      provider: 'fake',
      ...(found !== undefined && readSpeed(found.does)),
    });
    setResponses(found === undefined ? [] : [(context) => answer(found.does, context.messages)]);
    return provider;
  };
}

function readSpeed(step: object): { readonly tokensPerSecond?: number } {
  return 'tokensPerSecond' in step && typeof step.tokensPerSecond === 'number'
    ? { tokensPerSecond: step.tokensPerSecond }
    : {};
}
