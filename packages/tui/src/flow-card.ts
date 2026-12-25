import { BoxRenderable, TextRenderable } from '@opentui/core';
import type { Renderable, RenderContext } from '@opentui/core';

import { describeStand, drawRoad, hasProblems } from './flow-words.ts';
import type { FlowCard, JobLine } from './items.ts';
import { toLine, toStyledText } from './text.ts';
import type { Span } from './text.ts';
import { inkOf, STRENGTH, tintOf } from './theme.ts';
import type { Theme } from './theme.ts';

const BAR = 0.8;
const INDENT = 2;

interface Look {
  readonly context: RenderContext;
  readonly theme: Theme;
}

/** Where a flow stands, in the chat. */
export function createFlowCard(
  { flow, isCurrent }: FlowCard,
  { context, theme }: Look,
): Renderable {
  const card = new BoxRenderable(context, { flexDirection: 'row', flexShrink: 0, width: '100%' });
  const body = new BoxRenderable(context, { flexGrow: 1, flexShrink: 1, paddingLeft: INDENT });
  const faint = inkOf(theme, STRENGTH.faint);
  const add = (spans: readonly Span[]): void => {
    body.add(new TextRenderable(context, { content: toStyledText(spans), flexShrink: 0 }));
  };
  add([
    { color: inkOf(theme), isBold: true, text: 'flow' },
    { color: faint, text: `  ${toLine(flow.request)}` },
  ]);
  add(drawRoad(flow, theme));
  if (isCurrent || flow.isEnded) {
    add([{ color: inkOf(theme, STRENGTH.quiet), text: describeStand(flow) }]);
  }
  const needsYes = isCurrent && !flow.isEnded;
  if (needsYes) {
    add([
      { color: inkOf(theme), isBold: true, text: 'ctrl+g' },
      { color: faint, text: ' goes on   ' },
      { color: inkOf(theme), isBold: true, text: 'write' },
      { color: faint, text: ' what to change   ' },
      { color: inkOf(theme), isBold: true, text: '/flow' },
      { color: faint, text: ' shows the reports' },
    ]);
  }
  card.add(
    new BoxRenderable(context, {
      backgroundColor: tintOf(theme, BAR, flow.isEnded && !hasProblems(flow) ? 'ok' : 'asks'),
      flexShrink: 0,
      width: 1,
    }),
  );
  card.add(body);
  return card;
}

/** The place in the chat where another agent starts. */
export function createJobLine(
  { at, count, name, round }: JobLine,
  { context, theme }: Look,
): Renderable {
  const line = new BoxRenderable(context, { flexDirection: 'row', flexShrink: 0, width: '100%' });
  line.add(
    new TextRenderable(context, {
      content: toStyledText([
        { color: inkOf(theme, STRENGTH.full, 'works'), isBold: true, text: `▶ ${name}  ` },
        {
          color: inkOf(theme, STRENGTH.faint),
          text: `job ${at} of ${count}${round === 1 ? '' : ` · round ${round}`}  `,
        },
      ]),
      flexShrink: 0,
    }),
  );
  line.add(
    new BoxRenderable(context, {
      border: ['top'],
      borderColor: inkOf(theme, STRENGTH.faint),
      flexGrow: 1,
      height: 1,
    }),
  );
  return line;
}
