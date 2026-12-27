import { createFiles } from './file-changes.ts';
import type { PanelHost } from './panel.ts';
import type { Talk } from './talk.ts';
import { createLine, TextPanel } from './text-panel.ts';
import type { Content } from './text-panel.ts';
import { toLine } from './text.ts';

/** Shows what the project gets from a copy. Nothing changes before the developer says so. */
export async function openDelivery(host: PanelHost, talk: Talk): Promise<void> {
  const delivery = await talk.files.prepareDelivery();
  if (delivery === undefined) {
    return;
  }
  const { apart, files } = delivery;
  const createList = await createFiles(files);
  const content: Content = (context, theme) => [
    ...apart.map((path) =>
      createLine(context, theme, [toLine(path), '  you changed it too, yours stays']),
    ),
    ...createList(context, theme),
  ];
  const hasFiles = files.length > 0;
  host.open(
    new TextPanel(host.context, host.theme, {
      content,
      keys: hasFiles ? 'enter brings all   ↑ ↓ scroll   esc closes' : 'esc closes',
      onEnter: () => {
        host.close();
        if (hasFiles) {
          void talk.files.bring(delivery);
        }
      },
      title: 'Bring to your project',
    }),
  );
}
