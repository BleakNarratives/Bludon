import type { Backend } from '@udon/tui';
import clipboard from 'clipboardy';

import { openBrowser } from './browser.ts';

/** What the screen needs from the computer of the developer. */
export const DESKTOP: Pick<Backend, 'copy' | 'openUrl'> = {
  copy: async (text) => {
    try {
      await clipboard.write(text);
    } catch {
      // The terminal has copied it too.
    }
  },
  openUrl: openBrowser,
};
