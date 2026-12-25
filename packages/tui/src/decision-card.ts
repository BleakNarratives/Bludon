import { BoxRenderable, TextRenderable } from '@opentui/core';
import type { Renderable, RenderContext } from '@opentui/core';
import type { Decision } from '@udon/events';

import { BASES, countDecisions, describeState, findOpen, sortDecisions } from './decision-words.ts';
import { cut, toStyledText } from './text.ts';
import type { Span } from './text.ts';
import { inkOf, STRENGTH, tintOf } from './theme.ts';
import type { Theme } from './theme.ts';

const TINT = { bar: 0.8, ground: 0.07 } as const;
const INDENT = 2;
const TITLE_WIDTH = 68;
const GAP = 2;

export interface CardOptions {
  readonly context: RenderContext;
  readonly theme: Theme;
}

/** What the agent decided in one turn. Those with a result are only a number, because they need no look. */
export function createDecisionCard(
  all: readonly Decision[],
  { context, theme }: CardOptions,
): Renderable {
  const decisions = sortDecisions(all);
  const calm = decisions.filter(({ basis, state }) => state === 'open' && basis === 'tried');
  const shown = decisions.filter((one) => !calm.includes(one));
  const [first] = findOpen(decisions);
  const card = new BoxRenderable(context, { flexDirection: 'row', flexShrink: 0, width: '100%' });
  const body = new BoxRenderable(context, {
    backgroundColor: tintOf(theme, TINT.ground),
    flexGrow: 1,
    flexShrink: 1,
    paddingLeft: INDENT,
    paddingRight: INDENT,
  });
  const add = (spans: readonly Span[]): void => {
    const content = toStyledText(spans);
    body.add(
      new TextRenderable(context, {
        content,
        height: 1,
        truncate: true,
        width: '100%',
        wrapMode: 'none',
      }),
    );
  };
  add([
    { color: inkOf(theme), isBold: true, text: `${countDecisions(decisions.length)} without you` },
    { color: inkOf(theme, STRENGTH.faint), text: '  /decisions' },
  ]);
  for (const one of shown) {
    add(describeRow(one, theme));
  }
  if (calm.length > 0) {
    const text =
      shown.length === 0
        ? 'the agent tried all of them'
        : `${calm.length} more that the agent tried`;
    add([
      { color: inkOf(theme, STRENGTH.full, 'ok'), text: '◆ ' },
      { color: inkOf(theme, STRENGTH.quiet), text },
    ]);
  }
  card.add(
    new BoxRenderable(context, {
      backgroundColor: tintOf(
        theme,
        TINT.bar,
        first === undefined ? 'ok' : BASES[first.basis].role,
      ),
      flexShrink: 0,
      width: 1,
    }),
  );
  card.add(body);
  return card;
}

function describeRow(decision: Decision, theme: Theme): readonly Span[] {
  const { role, text } = describeState(decision);
  const isOpen = decision.state === 'open';
  const color = inkOf(theme, STRENGTH.full, role);
  return [
    { color, isBold: true, text: isOpen || decision.state === 'changes' ? '◆ ' : '✓ ' },
    {
      color: inkOf(theme, isOpen ? STRENGTH.full : STRENGTH.quiet),
      text: cut(decision.title, TITLE_WIDTH).padEnd(TITLE_WIDTH + GAP),
    },
    { color, text },
  ];
}
