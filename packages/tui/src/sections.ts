import { BoxRenderable, TextRenderable } from '@opentui/core';
import type { Renderable, RenderContext } from '@opentui/core';

import { toStyledText } from './text.ts';
import { inkOf } from './theme.ts';
import type { Theme } from './theme.ts';

const INDENT = 2;

/** A short title with short lines below it. People read this faster than sentences in a row. */
export interface Section {
  readonly title: string;
  readonly lines: readonly string[];
  /** The developer must not miss it. */
  readonly isWarning?: boolean;
}

export function createSections(
  context: RenderContext,
  theme: Theme,
  sections: readonly Section[],
): readonly Renderable[] {
  return sections.map(({ isWarning = false, lines, title }) => {
    const box = new BoxRenderable(context, { flexShrink: 0, marginBottom: 1, width: '100%' });
    const color = inkOf(theme, 1, isWarning ? 'asks' : 'accent');
    box.add(
      new TextRenderable(context, {
        content: toStyledText([{ color, isBold: true, text: title }]),
        flexShrink: 0,
      }),
    );
    for (const line of lines) {
      // A long line keeps its indent when it wraps.
      box.add(
        new TextRenderable(context, {
          content: toStyledText([{ color: inkOf(theme), text: line }]),
          flexShrink: 0,
          marginLeft: INDENT,
        }),
      );
    }
    return box;
  });
}
