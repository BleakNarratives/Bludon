import { BoxRenderable, TextRenderable } from '@opentui/core';
import type { Renderable, RenderContext } from '@opentui/core';
import { clean } from '@udon/events';

import { countParts, describeTime } from './fleet-words.ts';
import type { FleetCard } from './items.ts';
import { cut, toLine, toStyledText } from './text.ts';
import type { Span } from './text.ts';
import { inkOf, STRENGTH, tintOf } from './theme.ts';
import type { Theme } from './theme.ts';

const BAR = 0.8;
const INDENT = 2;
/** The message of the developer is in the chat. */
const REQUEST_LENGTH = 80;

/** One card for all agents of a fleet. Nothing else of them stands in the chat. */
export function createFleetCard(
  { fleet }: FleetCard,
  { context, theme }: { readonly context: RenderContext; readonly theme: Theme },
): Renderable {
  const { endedAt, model, parts, startedAt } = fleet;
  const isGood = parts.every(({ state }) => state === 'done');
  const faint = inkOf(theme, STRENGTH.faint);
  const time = endedAt === null ? '' : `   ${describeTime(endedAt - startedAt)}`;
  const lines: readonly (readonly Span[])[] = [
    [
      { color: inkOf(theme), isBold: true, text: 'fleet' },
      { color: faint, text: `  ${cut(toLine(clean(fleet.request)), REQUEST_LENGTH)}` },
    ],
    [
      {
        color: inkOf(theme, STRENGTH.quiet),
        text: parts.length === 0 ? 'The lead reads and plans.' : `${countParts(fleet)}   ${model}`,
      },
      { color: faint, text: time },
    ],
    [
      { color: inkOf(theme), isBold: true, text: '/fleet' },
      { color: faint, text: endedAt === null ? ' shows all of them live' : ' shows what each did' },
    ],
  ];
  const card = new BoxRenderable(context, { flexDirection: 'row', flexShrink: 0, width: '100%' });
  const body = new BoxRenderable(context, { flexGrow: 1, flexShrink: 1, paddingLeft: INDENT });
  for (const line of lines) {
    body.add(new TextRenderable(context, { content: toStyledText(line), flexShrink: 0 }));
  }
  const ended = isGood ? 'ok' : 'asks';
  card.add(
    new BoxRenderable(context, {
      backgroundColor: tintOf(theme, BAR, endedAt === null ? 'works' : ended),
      flexShrink: 0,
      width: 1,
    }),
  );
  card.add(body);
  return card;
}
