import { BoxRenderable, TextRenderable } from '@opentui/core';
import type { Renderable, RenderContext } from '@opentui/core';
import type { Check } from '@udon/events';

import { describeCheck, describeResult } from './check-words.ts';
import { toStyledText } from './text.ts';
import type { Span } from './text.ts';
import { inkOf, STRENGTH, tintOf } from './theme.ts';
import type { Theme } from './theme.ts';

const BAR = 0.8;
const INDENT = 2;
/** The reason of a failure is usually at the end. */
const FAILURE_LINES = 8;

/** The check of the project in a clean sandbox, in the chat. */
export function createCheckCard(
  check: Check,
  { context, theme }: { readonly context: RenderContext; readonly theme: Theme },
): Renderable {
  const { role, sign, word } = describeCheck(check);
  const card = new BoxRenderable(context, { flexDirection: 'row', flexShrink: 0, width: '100%' });
  const body = new BoxRenderable(context, { flexGrow: 1, flexShrink: 1, paddingLeft: INDENT });
  const faint = inkOf(theme, STRENGTH.faint);
  const add = (spans: readonly Span[]): void => {
    body.add(new TextRenderable(context, { content: toStyledText(spans), flexShrink: 0 }));
  };
  add([
    { color: inkOf(theme), isBold: true, text: 'check in a clean sandbox' },
    { color: faint, text: '  /check' },
  ]);
  const color = inkOf(theme, STRENGTH.full, role);
  add([
    { color, isBold: true, text: `${sign} ${word}  ` },
    { color: inkOf(theme), text: check.command },
    { color: faint, text: `  ${describeResult(check)}` },
  ]);
  if (check.state === 'failed') {
    const end = check.output.trimEnd().split('\n').slice(-FAILURE_LINES).join('\n');
    add([{ color: inkOf(theme, STRENGTH.quiet), text: end }]);
  }
  card.add(
    new BoxRenderable(context, {
      backgroundColor: tintOf(theme, BAR, role),
      flexShrink: 0,
      width: 1,
    }),
  );
  card.add(body);
  return card;
}
