import type { NoticeState, UdonEvent } from '@udon/events';
import type { OpenSessionOptions, UdonSession } from '@udon/session';

import type { Asking } from './asking.ts';
import type { ScreenLink, WantedSession } from './protocol.ts';
import type { Story } from './story.ts';

export type Hooks = Required<
  Pick<
    OpenSessionOptions,
    'mayGoOn' | 'onEvent' | 'onRecipe' | 'onRemote' | 'onStep' | 'permission'
  >
>;

/** Opens the engine. Only the command knows the providers. */
export type OpenHosted = (wanted: WantedSession, hooks: Hooks) => Promise<UdonSession>;

/** Calls the developer back, who has no screen of this session. `title` is its first message. */
export type OnNotice = (state: NoticeState, title: string) => void;

export interface HookNeeds extends Pick<Hooks, 'mayGoOn'> {
  readonly asking: Asking;
  readonly findScreen: () => ScreenLink | undefined;
  /** The session leaves the folder of the developer. */
  readonly isMoving: () => boolean;
  readonly story: Story;
  /** Tells all who look at the session. */
  readonly tell: (event: UdonEvent) => void;
}

/** What the engine asks and tells while a screen is there, and also without one. */
export function createHooks({
  asking,
  findScreen,
  isMoving,
  mayGoOn,
  story,
  tell,
}: HookNeeds): Hooks {
  return {
    ...asking.createHooks(),
    mayGoOn,
    onEvent: (event: UdonEvent) => {
      if (isMoving() && event.type === 'turn_ended') {
        // The work goes on in another folder, so it did not end.
        return;
      }
      story.add(event);
      tell(event);
    },
    onStep: (step) => {
      findScreen()?.onStep(step);
    },
  };
}
