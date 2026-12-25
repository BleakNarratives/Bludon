import { readAccounts, readModelName } from '@udon/config';
import type { Accounts } from '@udon/config';
import type { ModelProvider } from '@udon/provider-api';
import { findProject } from '@udon/workspace';

import { Ways } from './ways.ts';
import type { Rule, Way } from './ways.ts';

export interface WaysOptions {
  readonly home: string;
  /** `<provider>/<model>`, or a name from the config. */
  readonly model: string;
  readonly providers: readonly ModelProvider[];
  /** The folder where the developer started the session. */
  readonly project: string;
}

/** First all accounts with the first model, then all accounts with the next one. */
export async function openWays(options: WaysOptions): Promise<Ways> {
  const { home, model, providers } = options;
  const project = await findProject(options.project);
  const accounts = await readAccounts(home, project);
  refuseUnknown(accounts, providers);
  // Agents that watch can use another provider than the main one, and the same rule is for them.
  for (const { accounts: own } of providers) {
    const [first] = accounts.names[own?.key ?? ''] ?? [];
    if (first !== undefined) {
      own?.use(home, first);
    }
  }
  const { isFromProject, models } = model.includes('/')
    ? { isFromProject: false, models: [model] }
    : await readModelName(home, project, model);
  const [first, ...others] = models.flatMap((one): readonly Way[] => {
    const provider = one.slice(0, one.indexOf('/'));
    const key = providers.find(({ name }) => name === provider)?.accounts?.key ?? '';
    return (accounts.names[key] ?? [undefined]).map((account) => ({
      account,
      model: one,
      provider,
    }));
  });
  if (first === undefined) {
    throw new Error(`"${model}" has no model in your config.`);
  }
  const mayUse = createRule(accounts, providers);
  const notice = isFromProject
    ? `The project gives the name "${model}" to ${models.join(', then ')}.`
    : '';
  return new Ways([first, ...others], { home, mayUse, notice, providers });
}

/** Says which providers may get the work of a project. */
export async function readRule({
  home,
  project,
  providers,
}: Omit<WaysOptions, 'model'>): Promise<Rule> {
  return createRule(await readAccounts(home, await findProject(project)), providers);
}

function createRule({ isClosed, names }: Accounts, providers: readonly ModelProvider[]): Rule {
  return (provider) => {
    const key = providers.find(({ name }) => name === provider)?.accounts?.key ?? provider;
    return !isClosed || Object.hasOwn(names, key);
  };
}

/** A name that does nothing would let the developer believe in a rule that is not there. */
function refuseUnknown({ names }: Accounts, providers: readonly ModelProvider[]): void {
  const known = new Set(
    providers.flatMap(({ accounts }) => (accounts === undefined ? [] : [accounts.key])),
  );
  const unknown = Object.entries(names).find(
    ([key, list]) => !known.has(key) && list.some((name) => name !== 'default'),
  );
  if (unknown !== undefined) {
    throw new Error(
      `Udon knows only one account of "${unknown[0]}" for now. Write it as "${unknown[0]}: [default]" under "accounts" in your config.`,
    );
  }
}
