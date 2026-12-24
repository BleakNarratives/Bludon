import type { Backend } from '@udon/tui';
import clipboard from 'clipboardy';

import { openBrowser } from './browser.ts';

export { hasIconFont } from './icon-font.ts';

const ANSWER_MS = 2000;
const REDIRECT = { first: 300, last: 399 } as const;

/** What the screen needs from the computer of the developer. */
export const DESKTOP: Pick<Backend, 'copy' | 'isWebPage' | 'openUrl'> = {
  copy: async (text) => {
    try {
      await clipboard.write(text);
    } catch {
      // The terminal has copied it too.
    }
  },
  isWebPage: async (url) => {
    try {
      const { body, headers, status } = await fetch(url, {
        headers: { accept: 'text/html' },
        // The server is not trusted, so Udon does not follow it to another address.
        redirect: 'manual',
        signal: AbortSignal.timeout(ANSWER_MS),
      });
      await body?.cancel();
      const isMoved = status >= REDIRECT.first && status <= REDIRECT.last;
      return isMoved || headers.get('content-type')?.includes('text/html') === true;
    } catch {
      // It speaks another language than HTTP, or it does not answer.
      return false;
    }
  },
  openUrl: openBrowser,
};
