import { BoxRenderable, CodeRenderable, infoStringToFiletype, TextRenderable } from '@opentui/core';
import type { MarkdownBlock, Renderable, RenderContext, SyntaxStyle } from '@opentui/core';

import { isCommand } from './actions.ts';
import { SHELL } from './shell-grammar.ts';
import { inkOf, STRENGTH, tintOf } from './theme.ts';
import type { Theme } from './theme.ts';

/** A shorter command stands in the line that names it. */
const SHORT_COMMAND = 72;
const TINT = 0.05;
const INDENT = 2;

export interface BlockStyle {
  readonly context: RenderContext;
  readonly syntax: SyntaxStyle;
  readonly theme: Theme;
}

/** A long command, or one with several lines, needs a block of its own. */
export function needsBlock(tool: string, target: string): boolean {
  const text = target.trim();
  return isCommand(tool) && (text.includes('\n') || text.length > SHORT_COMMAND);
}

/** A command with its lines and its colors. `limit` is the number of lines of it. */
export function createCommandBlock(
  command: string,
  limit: number,
  { context, syntax, theme }: BlockStyle,
): Renderable {
  const lines = command.trim().split('\n');
  const code = lines.slice(0, limit).join('\n');
  const box = new BoxRenderable(context, { flexShrink: 0, width: '100%' });
  box.add(createCode(code, SHELL, { context, syntax, theme }));
  const rest = lines.length - limit;
  if (rest > 0) {
    const fg = inkOf(theme, STRENGTH.faint);
    const content = `… ${rest} more ${rest === 1 ? 'line' : 'lines'}, click to see all`;
    box.add(new TextRenderable(context, { content, fg, height: 1 }));
  }
  return box;
}

/** The code in an answer, on a ground of its own. */
export function createFence(
  { lang = '', text }: Pick<MarkdownBlock, 'lang' | 'text'>,
  style: BlockStyle,
): Renderable {
  const { context, theme } = style;
  const box = new BoxRenderable(context, {
    backgroundColor: tintOf(theme, TINT),
    flexShrink: 0,
    paddingLeft: INDENT,
    paddingRight: 1,
    width: '100%',
  });
  box.add(createCode(text.trimEnd(), infoStringToFiletype(lang), style));
  return box;
}

function createCode(
  content: string,
  filetype: string | undefined,
  { context, syntax, theme }: BlockStyle,
): Renderable {
  return new CodeRenderable(context, {
    content,
    fg: inkOf(theme),
    flexShrink: 0,
    syntaxStyle: syntax,
    width: '100%',
    wrapMode: 'word',
    ...(filetype !== undefined && { filetype }),
  });
}
