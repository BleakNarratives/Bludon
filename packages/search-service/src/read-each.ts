import type { WebPage } from '@udon/provider-api';

/**
 * For a service that reads one page in a call. It leaves out what nobody can read. When it can read
 * nothing at all, the reason can be the key, so it says the first one.
 */
export async function readEach(
  urls: readonly string[],
  read: (url: string) => Promise<WebPage>,
): Promise<readonly WebPage[]> {
  const answers = await Promise.allSettled(urls.map(async (url) => read(url)));
  const pages = answers.flatMap((one) => (one.status === 'fulfilled' ? [one.value] : []));
  const failed = answers.find((one) => one.status === 'rejected');
  if (pages.length === 0 && failed !== undefined) {
    throw failed.reason;
  }
  return pages;
}
