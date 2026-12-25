import { BoxRenderable, TextRenderable } from '@opentui/core';
import type { Renderable, RenderContext } from '@opentui/core';

import type { WatchCard } from './items.ts';
import { toStyledText } from './text.ts';
import { inkOf, STRENGTH, tintOf } from './theme.ts';
import type { Theme } from './theme.ts';

const TINT = { bar: 0.8, ground: 0.12 } as const;
const INDENT = 2;
const LEFT = 4;

/** What a watching agent told the main agent, beside the work. */
export function createWatchCard(
  { isStop, job, text }: WatchCard,
  { context, theme }: { readonly context: RenderContext; readonly theme: Theme },
): Renderable {
  const role = isStop ? 'asks' : 'works';
  const card = new BoxRenderable(context, {
    flexDirection: 'row',
    flexShrink: 0,
    marginLeft: LEFT,
  });
  const body = new BoxRenderable(context, {
    backgroundColor: tintOf(theme, TINT.ground, role),
    flexGrow: 1,
    flexShrink: 1,
    paddingLeft: INDENT,
    paddingRight: INDENT,
  });
  body.add(
    new TextRenderable(context, {
      content: toStyledText([
        { color: inkOf(theme, STRENGTH.full, role), isBold: true, text: job },
        {
          color: inkOf(theme, STRENGTH.faint),
          text: isStop ? '  stopped the step' : '  has a note',
        },
        { color: inkOf(theme), text: `\n${text}` },
      ]),
    }),
  );
  card.add(
    new BoxRenderable(context, {
      backgroundColor: tintOf(theme, TINT.bar, role),
      flexShrink: 0,
      width: 1,
    }),
  );
  card.add(body);
  return card;
}
