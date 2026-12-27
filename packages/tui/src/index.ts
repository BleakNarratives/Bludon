import { createCliRenderer } from '@opentui/core';

import type { ScreenOptions } from './backend.ts';
import type { LeftSession } from './end-talk.ts';
import { Screen } from './screen.ts';
import { addShellGrammar } from './shell-grammar.ts';
import { Stage } from './stage.ts';
import type { WizardBackend } from './wizard-backend.ts';
import { Wizard } from './wizard.ts';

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
export type { Choice, Levels, Topping, WizardBackend, WizardChoices } from './wizard-backend.ts';
export type { ConnectedService, ServiceBackend } from './service-backend.ts';
export type { LeftSession } from './end-talk.ts';
export type { ScreenOptions } from './backend.ts';

export interface OpenScreenOptions {
  /** What the terminal gave Udon, so that it may say how to open the session again. Empty for none. */
  readonly resumeToken: string;
  readonly wizard?: WizardBackend | undefined;
}

/**
 * Opens the screen until the developer leaves. Gives the session that was open last, or nothing
 * when they left before there was one. With a wizard, that comes first, and `load` starts after it.
 */
export async function openScreen(
  load: () => Promise<ScreenOptions>,
  { resumeToken, wizard }: OpenScreenOptions,
): Promise<LeftSession | undefined> {
  // A problem before the screen opens is for the terminal.
  const early = wizard === undefined ? await load() : undefined;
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
  renderer.setProgramResumeToken(resumeToken);
  addShellGrammar();
  try {
    const stage = new Stage(renderer, wizard?.settings ?? early?.backend.settings);
    const first = wizard && new Wizard(stage, wizard);
    const options = early ?? (await first?.run(load));
    if (options === undefined) {
      stage.leave();
      return undefined;
    }
    const screen = new Screen(stage, options);
    if (first?.order !== undefined) {
      void screen.talk.say(first.order);
    }
    return await screen.run();
  } finally {
    renderer.destroy();
    await renderer.closed;
  }
}
