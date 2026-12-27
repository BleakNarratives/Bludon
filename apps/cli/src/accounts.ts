import type { Ability, SandboxProvider } from '@udon/provider-api';

import { listAbilities } from './abilities.ts';
import { findHome, listSandboxes } from './home.ts';

type WithAccount = Pick<SandboxProvider, 'name' | 'title'> & Required<Pick<Ability, 'account'>>;

export interface Account {
  readonly provider: WithAccount;
  /** Says what the key is for. */
  readonly hint: string;
  readonly next: string;
}

/** What needs a key, apart from the models. */
export function listAccounts(): readonly Account[] {
  const home = findHome();
  const { browser, computer, search } = listAbilities(home);
  return [
    ...listSandboxes(home).flatMap(({ account, name, title }) =>
      account === undefined
        ? []
        : [
            {
              hint: 'machines for sandboxes, no models',
              next: `Work there: udon --sandbox ${name}`,
              provider: { account, name, ...(title !== undefined && { title }) },
            },
          ],
    ),
    ...[...search, ...browser, ...computer].flatMap(({ about, account, name, title }) =>
      account === undefined
        ? []
        : [{ hint: about, next: 'Turn it on: udon init', provider: { account, name, title } }],
    ),
  ];
}

export function findAccount(id: string): Account | undefined {
  return listAccounts().find(({ provider }) => provider.name === id);
}
