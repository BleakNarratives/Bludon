import type { BrowserProvider } from '@udon/provider-api';

import { createAgentBrowser, createEngine } from './agent-browser.ts';
import { createArdia } from './ardia.ts';
import { createHosted } from './hosted.ts';
import { createPlaywright } from './playwright.ts';

/** The browsers that an agent can use. The first one is the usual one. */
export function createBrowsers(home: string): readonly BrowserProvider[] {
  const engine = createEngine(home);
  return [
    createAgentBrowser(home, engine),
    createPlaywright(home),
    createArdia(),
    ...createHosted(home, engine),
  ];
}
