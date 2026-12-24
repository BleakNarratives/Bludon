import { createCliRenderer } from '@opentui/core';

import { Screen } from './screen.ts';
import type { ScreenOptions } from './screen.ts';

export type {
  Backend,
  Conversation,
  Dialog,
  EarlierSession,
  Endpoint,
  KnownPlace,
  ModelChoice,
  ModelSource,
  OpenOptions,
  Question,
  SignInWay,
} from './backend.ts';
export type { ScreenOptions } from './screen.ts';

/** Opens the screen until the developer leaves. Gives the id of the session that was open last. */
export async function openScreen(options: ScreenOptions): Promise<string | undefined> {
  const renderer = await createCliRenderer({
    // A click must not take the cursor out of the message box.
    autoFocus: false,
    consoleMode: 'disabled',
    enableMouseMovement: true,
    exitOnCtrlC: false,
    screenMode: 'alternate-screen',
    useMouse: true,
  });
  try {
    return await new Screen(renderer, options).run();
  } finally {
    renderer.destroy();
    await renderer.closed;
  }
}
