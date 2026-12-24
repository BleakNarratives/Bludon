import { countChanges } from './actions.ts';
import type { Delivery } from './backend.ts';
import { createDetail } from './item-view.ts';
import type { PanelHost } from './panel.ts';
import type { Talk } from './talk.ts';
import { createLine, TextPanel } from './text-panel.ts';
import type { Content } from './text-panel.ts';
import { toLine } from './text.ts';

/** The screen draws each line, so a very large change shows only its start. */
const FILES = 50;
const LINES = 60;

/** Shows what the project gets from a copy. Nothing changes before the developer says so. */
export async function openDelivery(host: PanelHost, talk: Talk): Promise<void> {
  const delivery = await talk.prepareDelivery();
  if (delivery === undefined) {
    return;
  }
  const content = await createContent(delivery);
  const hasFiles = delivery.files.length > 0;
  host.open(
    new TextPanel(host.context, host.theme, {
      content,
      keys: hasFiles ? 'enter brings all   ↑ ↓ scroll   esc closes' : 'esc closes',
      onEnter: () => {
        host.close();
        if (hasFiles) {
          void talk.bring(delivery);
        }
      },
      title: 'Bring to your project',
    }),
  );
}

async function createContent({ apart, files }: Delivery): Promise<Content> {
  const reading = files.slice(0, FILES).map(async ({ kind, path, readDifference }) => {
    const lines = await readDifference();
    const { added, removed } = countChanges(lines.join('\n'));
    const rest = lines.length - LINES;
    return {
      lines: rest > 0 ? [...lines.slice(0, LINES), `${rest} more lines`] : lines,
      title: [toLine(path), `  ${kind}  +${added} -${removed}`] as const,
    };
  });
  const shown = await Promise.all(reading);
  const others = files.slice(FILES);
  return (context, theme) => [
    ...apart.map((path) =>
      createLine(context, theme, [toLine(path), '  you changed it too, yours stays']),
    ),
    ...shown.flatMap(({ lines, title }) => [
      createLine(context, theme, title),
      createDetail(lines, { context, theme }),
    ]),
    ...others.map(({ kind, path }) => createLine(context, theme, [toLine(path), `  ${kind}`])),
  ];
}
