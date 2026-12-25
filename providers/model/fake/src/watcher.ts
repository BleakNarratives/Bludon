import type { Provider } from '@earendil-works/pi-ai';
import { fauxAssistantMessage, fauxProvider, fauxText } from '@earendil-works/pi-ai/providers/faux';
import { z } from 'zod';

/**
 * What an agent says that watches the main one, once, when it reads `sees`. It says "ok" to the
 * rest. It reads in parts that a test cannot know, so it has no order.
 */
export const watchStep = z.strictObject({
  /** Only the watcher with this text in its question says it. */
  asks: z.string().optional(),
  /** How long the watcher needs. */
  seconds: z.number().optional(),
  sees: z.string(),
  /** With `null`, the model fails. */
  watch: z.string().nullable(),
});

const MS_PER_SECOND = 1000;

/** Gives what a watching agent has to read now. Nothing when somebody else asks the model. */
function readNews(text: string): string | undefined {
  return /<new-[\da-f-]+>(?<news>[^]*)<\/new-/u.exec(text)?.groups?.['news'];
}

/**
 * Says what the test wrote for these news, and else that all is fine. Gives nothing when somebody
 * else asks the model.
 */
export function createWatcher(
  steps: readonly object[],
): (question: string) => Provider | undefined {
  const waiting = steps.flatMap((step) => {
    const { data } = watchStep.safeParse(step);
    return data === undefined ? [] : [data];
  });
  return (question) => {
    const news = readNews(question);
    if (news === undefined) {
      return;
    }
    const index = waiting.findIndex(
      ({ asks = '', sees }) => news.includes(sees) && question.includes(asks),
    );
    const [found] = index === -1 ? [] : waiting.splice(index, 1);
    const { provider, setResponses } = fauxProvider({
      models: [{ id: 'scripted-mini' }],
      provider: 'fake',
    });
    setResponses([
      async () => {
        await Bun.sleep((found?.seconds ?? 0) * MS_PER_SECOND);
        return found?.watch === null
          ? fauxAssistantMessage('', { errorMessage: 'No quota.', stopReason: 'error' })
          : fauxAssistantMessage(fauxText(found?.watch ?? 'ok'));
      },
    ]);
    return provider;
  };
}
