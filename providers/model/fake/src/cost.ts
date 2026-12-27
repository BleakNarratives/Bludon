import { calculateCost, createAssistantMessageEventStream } from '@earendil-works/pi-ai';
import type { Provider } from '@earendil-works/pi-ai';

/** A dollar for each token of an answer, so each answer costs something that a test sees. */
export const COST = { cacheRead: 0, cacheWrite: 0, input: 0, output: 1_000_000 };

type Stream = Provider['streamSimple'];

/** The provider for tests says that all is free, so this puts the price of the model in. */
export function addCost(streamSimple: Stream): Stream {
  return (model, context, options) => {
    const priced = createAssistantMessageEventStream();
    const send = async (): Promise<void> => {
      for await (const event of streamSimple(model, context, options)) {
        if (event.type === 'done') {
          const { message } = event;
          const usage = { ...message.usage, cost: calculateCost(model, message.usage) };
          priced.push({ ...event, message: { ...message, usage } });
        } else {
          priced.push(event);
        }
      }
      priced.end();
    };
    void send();
    return priced;
  };
}
