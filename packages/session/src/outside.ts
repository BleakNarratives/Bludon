import type { defineTool } from '@earendil-works/pi-coding-agent';
import type { BrowserProvider, ComputerProvider, SearchProvider } from '@udon/provider-api';

import { createBrowserTool } from './browser-tool.ts';
import { createComputerTools } from './computer-tools.ts';
import { createWebTool } from './web-tool.ts';
import type { Workplace } from './workplace.ts';

export { Gateway } from './gateway.ts';

/** What the developer lets the agent reach outside of the project. */
export interface Abilities {
  readonly browser?: BrowserProvider | undefined;
  readonly computer?: ComputerProvider | undefined;
  readonly search?: SearchProvider | undefined;
}

const NAME_LENGTH = 6;

interface OutsideWork {
  readonly place: Pick<Workplace, 'describe' | 'sandbox'>;
  readonly sessionId: string;
}

/** The tools for what is outside of the project. Only the agent of the session has them. */
export class Outside implements AsyncDisposable {
  public readonly tools: readonly ReturnType<typeof defineTool>[];
  readonly #close: () => Promise<void>;

  public constructor(
    { place, sessionId }: OutsideWork,
    { browser, computer, search }: Abilities = {},
  ) {
    // Two sessions must not share their pages. A long name breaks the path of a socket.
    const session = `u-${sessionId.slice(-NAME_LENGTH)}`;
    let isOpen = false;
    this.tools = [
      ...(search === undefined ? [] : [createWebTool(search)]),
      ...(browser === undefined
        ? []
        : [
            createBrowserTool(place, {
              isHosted: browser.isHosted ?? false,
              run: async (steps, signal) => {
                isOpen = true;
                return browser.run(session, steps, signal);
              },
            }),
          ]),
      // With the screen of the developer, an agent could leave its sandbox through any program.
      ...(computer === undefined || place.sandbox !== null ? [] : createComputerTools(computer)),
    ];
    this.#close = async () => {
      if (isOpen) {
        await browser?.close(session);
      }
    };
  }

  public async [Symbol.asyncDispose](): Promise<void> {
    // The developer can have closed the browser, and that is no problem at the end.
    await Promise.allSettled([this.#close()]);
  }
}
