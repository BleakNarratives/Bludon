import { createCliRenderer } from '@opentui/core';

import type { ScreenOptions } from './backend.ts';
import type { LeftSession } from './end-talk.ts';
import { Screen } from './screen.ts';
import { addShellGrammar } from './shell-grammar.ts';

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
export type { LeftSession } from './end-talk.ts';
export type { ScreenOptions } from './backend.ts';

/** Opens the screen until the developer leaves. Gives the session that was open last. */
export async function openScreen(options: ScreenOptions): Promise<LeftSession> {
  const renderer = await createCliRenderer({
    // A click must not take the cursor out of the message box.
    autoFocus: false,
    consoleMode: 'disabled',
    enableMouseMovement: true,
    exitOnCtrlC: false,
    // It would cover the session, and only a developer of Udon can read it.
    openConsoleOnError: false,
    screenMode: 'alternate-screen',
    useMouse: true,
  });
  addShellGrammar();
  try {
    return await new Screen(renderer, options).run();
  } finally {
    renderer.destroy();
    await renderer.closed;
  }
}
