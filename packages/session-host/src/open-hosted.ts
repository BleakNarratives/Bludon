import type { NoticeState } from '@udon/events';
import type { OpenSessionOptions, UdonSession } from '@udon/session';

import type { WantedSession } from './protocol.ts';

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
