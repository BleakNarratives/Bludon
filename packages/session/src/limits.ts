import type { ExtensionFactory } from '@earendil-works/pi-coding-agent';
import type { UdonEvent } from '@udon/events';

const PERCENT = 100;

/** Reports how much of a subscription is used, when the provider says so in its answers. */
export function watchLimits(onEvent: (event: UdonEvent) => void): ExtensionFactory {
  return (pi) => {
    pi.on('after_provider_response', ({ headers }) => {
      const sessionPercent = readLimit(headers, '5h', 'primary');
      const weekPercent = readWeek(headers);
      if (sessionPercent !== undefined || weekPercent !== undefined) {
        onEvent({ sessionPercent, type: 'limits', weekPercent });
      }
    });
  };
}

/** How much of the week is used, in percent. Nothing when the provider does not say it. */
export function readWeek(headers: Readonly<Record<string, string>>): number | undefined {
  return readLimit(headers, '7d', 'secondary');
}

/** Claude names a share of 1, and ChatGPT names percent. */
function readLimit(
  headers: Readonly<Record<string, string>>,
  claude: string,
  chatGpt: string,
): number | undefined {
  const share = headers[`anthropic-ratelimit-unified-${claude}-utilization`];
  const percent =
    share === undefined
      ? Number(headers[`x-codex-${chatGpt}-used-percent`])
      : Number(share) * PERCENT;
  return Number.isFinite(percent) ? Math.round(percent) : undefined;
}
