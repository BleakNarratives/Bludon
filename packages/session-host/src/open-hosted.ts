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
