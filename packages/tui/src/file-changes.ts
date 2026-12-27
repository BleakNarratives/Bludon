import { clean } from '@udon/events';

import { createDetail } from './action-view.ts';
import { countChanges } from './actions.ts';
import type { ChangedFile } from './backend.ts';
import { createLine } from './text-panel.ts';
import type { Content } from './text-panel.ts';
import { toLine } from './text.ts';

/** The screen draws each line, so a very large change shows only its start. */
const FILES = 50;
const LINES = 60;

/** Files with their changes, one after the other. */
export async function createFiles(files: readonly ChangedFile[]): Promise<Content> {
  const reading = files.slice(0, FILES).map(async ({ kind, path, readDifference }) => {
    // A file can hold codes that move the cursor or write the clipboard of the terminal.
    const difference = await readDifference();
    const lines = difference.map((line) => clean(line));
    const { added, removed } = countChanges(lines.join('\n'));
    const rest = lines.length - LINES;
    return {
      lines: rest > 0 ? [...lines.slice(0, LINES), `${rest} more lines`] : lines,
      title: [toLine(clean(path)), `  ${kind}  +${added} -${removed}`] as const,
    };
  });
  const shown = await Promise.all(reading);
  const others = files.slice(FILES);
  return (context, theme) => [
    ...shown.flatMap(({ lines, title }) => [
      createLine(context, theme, title),
      createDetail(lines, { context, theme }),
    ]),
    ...others.map(({ kind, path }) =>
      createLine(context, theme, [toLine(clean(path)), `  ${kind}`]),
    ),
  ];
}
