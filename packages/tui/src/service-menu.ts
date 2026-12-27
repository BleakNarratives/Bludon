import type { Dialog } from './dialog.ts';
import type { Entry } from './model-menu.ts';
import type { ConnectedService, ServiceBackend } from './service-backend.ts';

export interface ServiceMenuOptions {
  readonly backend: ServiceBackend;
  /** Opens a panel for the questions. */
  readonly openDialog: (title: string) => Dialog;
  /** The list is another one after each change. */
  readonly onChanged: () => Promise<void>;
}

const HINTS = {
  remove: 'the agent cannot use it any more',
  'sign in': 'opens your browser',
  'sign out': 'Udon forgets the login',
} as const;

/** The services that the agent can use now, and then all that the developer can connect. */
export async function createServiceMenu(options: ServiceMenuOptions): Promise<readonly Entry[]> {
  const { backend, onChanged, openDialog } = options;
  const { connected, known } = await backend.listServices();
  return [
    ...connected.map((service) => ({
      group: 'The agent can use',
      hint: service.note,
      id: `connected ${service.id}`,
      run: async () => change(service, options),
      text: service.id,
    })),
    {
      group: 'Connect',
      id: 'add',
      run: async () => {
        await backend.addService(openDialog('Your own service'));
        await onChanged();
      },
      text: 'Your own, with an address or a command',
    },
    ...known.map(({ about, id, name }) => ({
      group: 'Connect',
      id,
      run: async () => {
        await backend.connectService(id, openDialog(name));
        await onChanged();
      },
      text: about === '' ? name : `${name}: ${about}`,
    })),
  ];
}

async function change(
  { changes, id }: ConnectedService,
  { backend, onChanged, openDialog }: ServiceMenuOptions,
): Promise<void> {
  const dialog = openDialog(id);
  if (changes.length === 0) {
    dialog.tell('It is in .udon/config.yaml, for the whole team. Change it in that file.');
    return;
  }
  const answer = await dialog.ask({
    choices: changes.map((one) => ({ hint: HINTS[one], id: one, label: one })),
    message: 'What do you want to do?',
  });
  const chosen = changes.find((one) => one === answer);
  if (chosen !== undefined) {
    await backend.changeService(id, chosen, dialog);
  }
  await onChanged();
}
