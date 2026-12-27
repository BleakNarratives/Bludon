import { AskPanel } from './ask-panel.ts';
import type { CommandHost } from './command-host.ts';
import { ListPanel } from './list-panel.ts';
import { createServiceMenu } from './service-menu.ts';

/** Opens the services that the agent can use. A sign-in asks its questions in the same place. */
export async function openServices(host: CommandHost): Promise<void> {
  let dialog: AskPanel | undefined;
  let entries: Awaited<ReturnType<typeof createServiceMenu>> = [];
  const choose = async (id: string): Promise<void> => {
    try {
      await entries.find((entry) => entry.id === id)?.run();
    } catch (error) {
      // The developer may have closed the panel, and then the reason is known.
      if (dialog !== undefined && host.isOpen(dialog)) {
        dialog.tell(error instanceof Error ? error.message : String(error));
      }
    }
  };
  const panel = new ListPanel(host.context, host.theme, {
    keys: 'type to search   enter chooses   esc closes',
    onChoose: ({ id }) => {
      void choose(id);
    },
    title: 'Services for the agent',
  });
  host.open(panel);
  try {
    entries = await createServiceMenu({
      backend: host.backend,
      onChanged: async () => {
        // The developer may have gone on with something else.
        if (dialog !== undefined && host.isOpen(dialog)) {
          await openServices(host);
        }
      },
      openDialog: (title) => {
        dialog = new AskPanel(host.context, host.theme, {
          onBack: () => {
            void openServices(host);
          },
          title,
        });
        host.open(dialog);
        return dialog;
      },
    });
  } catch (error) {
    host.close();
    host.view.tell(error instanceof Error ? error.message : String(error));
    return;
  }
  if (host.isOpen(panel)) {
    panel.show(entries);
  }
}
