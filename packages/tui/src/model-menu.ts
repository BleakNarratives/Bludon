import type { Backend, Dialog, ModelChoice, ModelSource } from './backend.ts';
import type { Row } from './list.ts';

export interface Entry extends Row {
  readonly run: () => Promise<void>;
}

export interface ModelMenuOptions {
  readonly backend: Pick<Backend, 'connect' | 'listModels' | 'listSources' | 'signIn'>;
  /** The id of the model that the session uses. */
  readonly current: string;
  readonly onUse: (model: ModelChoice) => Promise<void>;
  /** Opens a panel for the questions of a sign-in. */
  readonly openDialog: (title: string) => Dialog;
  /** After a sign-in, the list has new models. */
  readonly onConnected: () => Promise<void>;
}

const GROUPS = {
  account: 'Connect an account or a subscription',
  key: 'Connect with a key',
} as const;

/** The models that work now under the name of their provider, then the providers that the developer can connect. */
export async function createModelMenu(options: ModelMenuOptions): Promise<readonly Entry[]> {
  const { backend, current, onUse } = options;
  const [models, sources] = await Promise.all([backend.listModels(), backend.listSources()]);
  const inUse = models.find(({ id }) => id === current)?.source;
  const sorted = [...Map.groupBy(models, ({ source }) => source)]
    // The provider in use comes first.
    .toSorted(([one], [other]) => Number(other === inUse) - Number(one === inUse))
    .flatMap(([, own]) => own);
  return [
    ...sorted.map((model) => ({
      group: model.source,
      hint: model.id === current ? 'in use' : '',
      id: model.id,
      run: async () => onUse(model),
      text: model.name,
    })),
    ...sources
      .filter(({ isConnected, ways }) => !isConnected && ways.length > 0)
      // Most people have a subscription.
      .toSorted((one, other) => Number(hasAccount(other)) - Number(hasAccount(one)))
      .map((source) => ({
        group: hasAccount(source) ? GROUPS.account : GROUPS.key,
        id: `connect ${source.id}`,
        run: async () => signIn(source, options),
        text: source.name,
      })),
    {
      group: GROUPS.key,
      id: 'connect',
      run: async () => connect(options),
      text: 'Your own address',
    },
  ];
}

function hasAccount({ ways }: ModelSource): boolean {
  return ways.includes('oauth');
}

async function signIn(
  { id, name, ways }: ModelSource,
  { backend, onConnected, openDialog }: ModelMenuOptions,
): Promise<void> {
  const dialog = openDialog(name);
  const [first = 'api_key'] = ways;
  const answer =
    ways.length > 1
      ? await dialog.ask({
          choices: [
            { id: 'oauth', label: 'With an account or a subscription' },
            { id: 'api_key', label: 'With a key' },
          ],
          message: 'How do you want to sign in?',
        })
      : first;
  await backend.signIn(id, answer === 'oauth' ? 'oauth' : 'api_key', dialog);
  await onConnected();
}

async function connect({ backend, onConnected, openDialog }: ModelMenuOptions): Promise<void> {
  const dialog = openDialog('Your own address');
  const id = await dialog.ask({ message: 'A name for it', placeholder: 'for example local' });
  const url = await dialog.ask({
    message: 'The address',
    placeholder: 'http://localhost:11434/v1',
  });
  const api = await dialog.ask({
    choices: [
      { id: 'openai', label: 'OpenAI' },
      { id: 'anthropic', label: 'Anthropic' },
    ],
    message: 'What is it compatible with?',
  });
  const key = await dialog.ask({
    isSecret: true,
    message: 'Its key (leave it empty when it needs none)',
  });
  const endpoint = {
    api: api === 'anthropic' ? 'anthropic' : 'openai',
    id: id.trim(),
    url: url.trim(),
  } as const;
  await backend.connect(endpoint, key.trim());
  await onConnected();
}
