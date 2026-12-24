import { AskPanel } from './ask-panel.ts';
import type { Backend, ModelChoice } from './backend.ts';
import { ListPanel } from './list-panel.ts';
import { createModelMenu } from './model-menu.ts';
import type { PanelHost } from './panel.ts';

export interface ModelPanelOptions {
  readonly backend: Backend;
  readonly current: string;
  readonly onUse: (model: ModelChoice) => Promise<void>;
}

/** Opens the list of models. A sign-in asks its questions in the same place. */
export async function openModels(host: PanelHost, options: ModelPanelOptions): Promise<void> {
  let dialog: AskPanel | undefined;
  let entries: Awaited<ReturnType<typeof createModelMenu>> = [];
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
    keys: 'enter chooses   esc closes',
    onChoose: ({ id }) => {
      void choose(id);
    },
    title: 'Models',
  });
  host.open(panel);
  entries = await createModelMenu({
    ...options,
    onConnected: async () => openModels(host, options),
    onUse: async (model) => {
      host.close();
      await options.onUse(model);
    },
    openDialog: (title) => {
      dialog = new AskPanel(host.context, host.theme, {
        onBack: () => {
          void openModels(host, options);
        },
        title,
      });
      host.open(dialog);
      return dialog;
    },
  });
  if (host.isOpen(panel)) {
    panel.show(entries, entries.find(({ hint }) => hint === 'in use')?.id);
  }
}
